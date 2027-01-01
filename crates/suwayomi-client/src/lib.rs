use reqwest::{redirect::Policy, Client, StatusCode};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use url::Url;

const MAX_RESPONSE_BYTES: usize = 4 * 1024 * 1024;
const JWT_ACCESS_LIFETIME_SECONDS: u64 = 300;

fn normalize_image_mime(content_type: &str) -> Option<&'static str> {
    match content_type
        .split(';')
        .next()?
        .trim()
        .to_ascii_lowercase()
        .as_str()
    {
        "image/jpeg" | "image/jpg" => Some("image/jpeg"),
        "image/png" => Some("image/png"),
        "image/webp" => Some("image/webp"),
        "image/gif" => Some("image/gif"),
        "image/avif" => Some("image/avif"),
        _ => None,
    }
}

fn validate_filter_change(value: &Value, depth: usize) -> bool {
    if depth > 8 {
        return false;
    }
    let Some(object) = value.as_object() else {
        return false;
    };
    let allowed = [
        "position",
        "selectState",
        "textState",
        "checkBoxState",
        "triState",
        "sortState",
        "groupChange",
    ];
    if object.keys().any(|key| !allowed.contains(&key.as_str())) {
        return false;
    }
    let Some(position) = object.get("position").and_then(Value::as_i64) else {
        return false;
    };
    if !(0..=200).contains(&position) {
        return false;
    }
    let mut has_state = false;
    if let Some(value) = object.get("selectState") {
        has_state = true;
        if value.as_i64().is_none_or(|n| !(0..=500).contains(&n)) {
            return false;
        }
    }
    if let Some(value) = object.get("textState") {
        has_state = true;
        if value.as_str().is_none_or(|text| text.len() > 500) {
            return false;
        }
    }
    if let Some(value) = object.get("checkBoxState") {
        has_state = true;
        if !value.is_boolean() {
            return false;
        }
    }
    if let Some(value) = object.get("triState") {
        has_state = true;
        if !matches!(value.as_str(), Some("IGNORE" | "INCLUDE" | "EXCLUDE")) {
            return false;
        }
    }
    if let Some(value) = object.get("sortState") {
        has_state = true;
        let Some(sort) = value.as_object() else {
            return false;
        };
        if sort.len() != 2
            || !sort.get("ascending").is_some_and(Value::is_boolean)
            || sort
                .get("index")
                .and_then(Value::as_i64)
                .is_none_or(|n| !(0..=200).contains(&n))
        {
            return false;
        }
    }
    if let Some(value) = object.get("groupChange") {
        has_state = true;
        if !validate_filter_change(value, depth + 1) {
            return false;
        }
    }
    has_state
}

pub fn validate_source_filter_changes(filters: &Value) -> Result<(), String> {
    let Some(changes) = filters.as_array() else {
        return Err("Filtros de fuente no válidos".into());
    };
    if changes.len() > 64
        || changes
            .iter()
            .any(|change| !validate_filter_change(change, 0))
    {
        return Err("Filtros de fuente no válidos".into());
    }
    Ok(())
}

#[derive(Clone, Debug)]
pub enum Auth {
    None,
    Basic { username: String, password: String },
    Bearer(String),
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenBundle {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at: u64,
}

impl TokenBundle {
    pub fn needs_refresh(&self) -> bool {
        unix_now().saturating_add(30) >= self.expires_at
    }
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[derive(Clone)]
pub struct SuwayomiClient {
    base: Url,
    http: Client,
    auth: Auth,
}

#[derive(Serialize)]
struct GraphqlRequest<'a> {
    query: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    variables: Option<&'a Value>,
}

#[derive(Deserialize)]
struct GraphqlResponse<T> {
    data: Option<T>,
    errors: Option<Vec<GraphqlError>>,
}

#[derive(Deserialize)]
struct GraphqlError {
    message: String,
}

impl SuwayomiClient {
    pub fn new(base: &str, auth: Auth) -> Result<Self, String> {
        let mut base = Url::parse(base).map_err(|_| "URL de Suwayomi no válida")?;
        if !matches!(base.scheme(), "http" | "https")
            || base.host_str().is_none()
            || !base.username().is_empty()
            || base.password().is_some()
            || base.query().is_some()
            || base.fragment().is_some()
        {
            return Err("Usa una URL http(s) sin credenciales ni parámetros".into());
        }
        let clean_path = base.path().trim_end_matches('/').to_string();
        base.set_path(&clean_path);
        static POOL: std::sync::OnceLock<Client> = std::sync::OnceLock::new();
        if let Some(http) = POOL.get() {
            return Ok(Self { base, http: http.clone(), auth });
        }
        let http = Client::builder()
            .pool_max_idle_per_host(4)
            .timeout(Duration::from_secs(20))
            .connect_timeout(Duration::from_secs(5))
            .redirect(Policy::none())
            .build()
            .map_err(|_| "No se pudo preparar la conexión con Suwayomi")?;
        Ok(Self { base, http: POOL.get_or_init(||http).clone(), auth })
    }

    pub fn version_url(&self) -> Result<Url, String> {
        self.url("/api/graphql")
    }

    fn url(&self, path: &str) -> Result<Url, String> {
        let mut url = self.base.clone();
        let prefix = self.base.path().trim_end_matches('/');
        url.set_path(&format!("{prefix}{path}"));
        Ok(url)
    }

    pub async fn login(&self, username: &str, password: &str) -> Result<TokenBundle, String> {
        if username.trim().is_empty()
            || username.len() > 128
            || password.is_empty()
            || password.len() > 512
        {
            return Err("Credenciales de Suwayomi no válidas".into());
        }
        let variables = serde_json::json!({"input":{"username":username,"password":password}});
        let result: Value = self.graphql("mutation Login($input: LoginInput!) { login(input: $input) { accessToken refreshToken } }", Some(&variables)).await?;
        let login = result
            .get("login")
            .ok_or("Suwayomi no permite iniciar sesión con JWT; activa ui_login")?;
        let access_token = login
            .get("accessToken")
            .and_then(Value::as_str)
            .filter(|v| !v.is_empty())
            .ok_or("Suwayomi no devolvió un token de acceso")?
            .to_string();
        let refresh_token = login
            .get("refreshToken")
            .and_then(Value::as_str)
            .filter(|v| !v.is_empty())
            .ok_or("Suwayomi no devolvió un token de renovación")?
            .to_string();
        Ok(TokenBundle {
            access_token,
            refresh_token,
            expires_at: unix_now().saturating_add(JWT_ACCESS_LIFETIME_SECONDS),
        })
    }

    pub async fn refresh(&self, refresh_token: &str) -> Result<TokenBundle, String> {
        if refresh_token.is_empty() || refresh_token.len() > 8192 {
            return Err("Token de renovación no válido".into());
        }
        let variables = serde_json::json!({"input":{"refreshToken":refresh_token}});
        let result: Value = self.graphql("mutation RefreshToken($input: RefreshTokenInput!) { refreshToken(input: $input) { accessToken } }", Some(&variables)).await?;
        let access_token = result
            .get("refreshToken")
            .and_then(|v| v.get("accessToken"))
            .and_then(Value::as_str)
            .filter(|v| !v.is_empty())
            .ok_or("Suwayomi no devolvió un token renovado")?
            .to_string();
        Ok(TokenBundle {
            access_token,
            refresh_token: refresh_token.to_string(),
            expires_at: unix_now().saturating_add(JWT_ACCESS_LIFETIME_SECONDS),
        })
    }

    pub async fn about(&self) -> Result<Value, String> {
        self.graphql(
            "query AboutSuwayomi { aboutServer { version name buildType } }",
            None,
        )
        .await
    }

    pub async fn sources(&self) -> Result<Value, String> {
        self.graphql("query SuwayomiSources { sources(first: 100) { totalCount nodes { id name lang supportsLatest iconUrl } } }", None).await
    }

    pub async fn library(&self, first: u32) -> Result<Value, String> {
        if !(1..=100).contains(&first) {
            return Err("Tamaño de página de biblioteca no válido".into());
        }
        let variables = serde_json::json!({"first": first});
        self.graphql("query SuwayomiLibrary($first: Int!) { mangas(filter: { inLibrary: { equalTo: true } }, first: $first) { totalCount nodes { id title url sourceId thumbnailUrl inLibrary unreadCount categories { nodes { id name } } source { id name lang } firstUnreadChapter { id name lastPageRead pageCount isRead } } } }", Some(&variables)).await
    }

    pub async fn browse_source(
        &self,
        source_id: &str,
        kind: &str,
        page: u32,
        query: Option<&str>,
    ) -> Result<Value, String> {
        self.browse_source_with_filters(source_id, kind, page, query, None)
            .await
    }

    pub async fn browse_source_with_filters(
        &self,
        source_id: &str,
        kind: &str,
        page: u32,
        query: Option<&str>,
        filters: Option<&Value>,
    ) -> Result<Value, String> {
        if source_id.is_empty()
            || source_id.len() > 32
            || !source_id.bytes().all(|b| b.is_ascii_digit())
            || !(1..=100).contains(&page)
        {
            return Err("Parámetros de búsqueda no válidos".into());
        }
        if !["SEARCH", "POPULAR", "LATEST"].contains(&kind) {
            return Err("Tipo de exploración no válido".into());
        }
        let search = query.unwrap_or_default().trim();
        if (kind == "SEARCH" && search.is_empty()) || search.len() > 200 {
            return Err("Introduce un título válido".into());
        }
        if let Some(changes) = filters {
            validate_source_filter_changes(changes)?;
        }
        let mut variables =
            serde_json::json!({"input":{"source":source_id,"type":kind,"page":page}});
        if !search.is_empty() {
            variables["input"]["query"] = serde_json::json!(search);
        }
        if let Some(changes) = filters {
            variables["input"]["filters"] = changes.clone();
        }
        self.graphql("mutation BrowseSource($input: FetchSourceMangaInput!) { fetchSourceManga(input: $input) { hasNextPage mangas { id title url sourceId thumbnailUrl inLibrary author artist description genre } } }", Some(&variables)).await
    }

    pub async fn user_profile(&self) -> Result<Value, String> {
        self.graphql(
            "query SuwayomiCurrentUser { user { id username roles permissions } }",
            None,
        )
        .await
    }

    fn require_permission(profile: &Value, required: &str) -> Result<(), String> {
        let user = profile
            .get("user")
            .ok_or("Suwayomi no devolvió el usuario autenticado")?;
        let roles = user
            .get("roles")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        if roles.iter().any(|role| role.as_str() == Some("ADMIN")) {
            return Ok(());
        }
        let permissions = user
            .get("permissions")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        if permissions
            .iter()
            .any(|permission| permission.as_str() == Some(required))
        {
            Ok(())
        } else {
            Err("Tu cuenta de Suwayomi no tiene permiso para esta operación".into())
        }
    }

    fn validate_store_url(index_url: &str) -> Result<(), String> {
        let url = Url::parse(index_url).map_err(|_| "URL del repositorio no válida")?;
        let host = url.host_str().unwrap_or("").to_ascii_lowercase();
        if url.scheme() != "https"
            || url.username() != ""
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
            || host.is_empty()
            || host == "localhost"
            || host.ends_with(".localhost")
            || host.ends_with(".local")
            || host.ends_with(".internal")
            || host.parse::<std::net::IpAddr>().is_ok()
        {
            return Err("Usa una URL pública HTTPS sin credenciales ni parámetros".into());
        }
        Ok(())
    }

    pub async fn update_manga_library(
        &self,
        manga_id: i32,
        in_library: bool,
    ) -> Result<Value, String> {
        if manga_id <= 0 {
            return Err("Manga no válido".into());
        }
        let vars = serde_json::json!({"input":{"id":manga_id,"patch":{"inLibrary":in_library}}});
        self.graphql("mutation UpdateMangaLibrary($input: UpdateMangaInput!) { updateManga(input: $input) { manga { id inLibrary } } }", Some(&vars)).await
    }

    fn positive_id(input: &Value, key: &str) -> Result<i64, String> {
        input[key].as_i64().filter(|id| *id > 0 && *id <= i32::MAX as i64)
            .ok_or_else(|| "Seguimiento no válido".into())
    }

    fn validate_positive_ids(value: &Value, limit: usize) -> Result<(), String> {
        let ids = value
            .as_array()
            .ok_or("La lista de identificadores no es valida")?;
        if ids.is_empty()
            || ids.len() > limit
            || ids
                .iter()
                .any(|id| id.as_i64().is_none_or(|id| id <= 0 || id > i32::MAX as i64))
        {
            return Err("La lista de identificadores no es valida".into());
        }
        Ok(())
    }

    /// Executes only explicit, bounded user actions. Callers never supply GraphQL text.
    /// Suwayomi remains the final authority for account permissions.
    fn prepare_user_action(action: &str, input: &Value) -> Result<(String, Value), String> {
        let (field, input_type, safe_input) = match action {
            "source.preference" => {
                let source = input["source"].as_str().filter(|s| s.parse::<i64>().is_ok())
                    .ok_or("Fuente no válida")?;
                let change = input["change"].as_object().ok_or("Preferencia no válida")?;
                let valid = change.len() == 2 && input["change"]["position"].as_u64().is_some_and(|p| p < 10000)
                    && change.iter().any(|(key, value)| match key.as_str() {
                        "checkBoxState" | "switchState" => value.is_boolean(),
                        "editTextState" | "listState" => value.as_str().is_some_and(|s| s.len() <= 8192),
                        "multiSelectState" => value.as_array().is_some_and(|a| a.len() <= 500 && a.iter().all(|v| v.as_str().is_some_and(|s| s.len() <= 512))),
                        _ => false,
                    });
                if !valid { return Err("Preferencia no válida".into()); }
                ("updateSourcePreference", "UpdateSourcePreferenceInput",
                    serde_json::json!({"source":source,"change":change}))
            }
            "category.create" => {
                let name = input
                    .get("name")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .unwrap_or("");
                if name.is_empty() || name.len() > 80 {
                    return Err("El nombre de categoria debe tener entre 1 y 80 caracteres".into());
                }
                (
                    "createCategory",
                    "CreateCategoryInput",
                    serde_json::json!({"name":name}),
                )
            }
            "category.rename" => {
                if input
                    .get("id")
                    .and_then(Value::as_i64)
                    .is_none_or(|id| id <= 0 || id > i32::MAX as i64)
                {
                    return Err("Categoria no valida".into());
                }
                let patch = input
                    .get("patch")
                    .and_then(Value::as_object)
                    .ok_or("Cambio de categoria no valido")?;
                let name = patch
                    .get("name")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .unwrap_or("");
                if patch.len() != 1 || name.is_empty() || name.len() > 80 {
                    return Err("El nombre de categoria debe tener entre 1 y 80 caracteres".into());
                }
                (
                    "updateCategory",
                    "UpdateCategoryInput",
                    serde_json::json!({"id":input["id"],"patch":{"name":name}}),
                )
            }
            "category.delete" => {
                let id = input
                    .get("categoryId")
                    .and_then(Value::as_i64)
                    .filter(|id| *id > 0 && *id <= i32::MAX as i64)
                    .ok_or("Categoria no valida")?;
                (
                    "deleteCategory",
                    "DeleteCategoryInput",
                    serde_json::json!({"categoryId":id}),
                )
            }
            "manga.categories" => {
                if input
                    .get("id")
                    .and_then(Value::as_i64)
                    .is_none_or(|id| id <= 0 || id > i32::MAX as i64)
                {
                    return Err("Manga no valido".into());
                }
                let patch = input
                    .get("patch")
                    .and_then(Value::as_object)
                    .ok_or("Cambio de categorias no valido")?;
                if patch.is_empty()
                    || patch.keys().any(|key| {
                        !["addToCategories", "removeFromCategories", "clearCategories"]
                            .contains(&key.as_str())
                    })
                    || patch
                        .get("clearCategories")
                        .is_some_and(|value| !value.is_boolean())
                {
                    return Err("Cambio de categorias no valido".into());
                }
                let mut safe_patch = serde_json::Map::new();
                for key in ["addToCategories", "removeFromCategories"] {
                    if let Some(ids) = patch.get(key) {
                        Self::validate_positive_ids(ids, 100)?;
                        safe_patch.insert(key.to_string(), ids.clone());
                    }
                }
                if let Some(clear) = patch.get("clearCategories") {
                    safe_patch.insert("clearCategories".into(), clear.clone());
                }
                (
                    "updateMangaCategories",
                    "UpdateMangaCategoriesInput",
                    serde_json::json!({"id":input["id"],"patch":Value::Object(safe_patch)}),
                )
            }
            "settings.user" => {
                let settings = input
                    .get("userSettings")
                    .and_then(Value::as_object)
                    .ok_or("Preferencias personales no validas")?;
                let allowed = [
                    "autoDownloadNewChapters",
                    "autoDownloadNewChaptersLimit",
                    "autoDownloadIgnoreReUploads",
                    "updateMangas",
                    "excludeCompleted",
                    "excludeEntryWithUnreadChapters",
                    "excludeNotStarted",
                    "excludeUnreadChapters",
                ];
                if settings.is_empty()
                    || settings.keys().any(|key| !allowed.contains(&key.as_str()))
                    || settings.iter().any(|(key, value)| {
                        if key == "autoDownloadNewChaptersLimit" {
                            value.as_i64().is_none_or(|n| !(0..=500).contains(&n))
                        } else {
                            !value.is_boolean()
                        }
                    })
                {
                    return Err("Preferencias personales no validas".into());
                }
                (
                    "setUserSettings",
                    "SetUserSettingsInput",
                    serde_json::json!({"userSettings":input["userSettings"]}),
                )
            }
            "settings.server" => {
                // Server-wide settings. Closed list on purpose: the same Suwayomi input
                // also carries passwords, database, proxy, path and network fields.
                let settings = input
                    .get("settings")
                    .and_then(Value::as_object)
                    .ok_or("Ajustes del servidor no validos")?;
                let valid = |key: &str, value: &Value| match key {
                    "downloadAsCbz"
                    | "debugLogsEnabled"
                    | "autoBackupIncludeManga"
                    | "autoBackupIncludeCategories"
                    | "autoBackupIncludeChapters"
                    | "autoBackupIncludeHistory"
                    | "autoBackupIncludeTracking" => value.is_boolean(),
                    "maxSourcesInParallel" => {
                        value.as_i64().is_some_and(|n| (1..=20).contains(&n))
                    }
                    "backupInterval" | "backupTTL" => {
                        value.as_i64().is_some_and(|n| (0..=365).contains(&n))
                    }
                    // Hours; 0 disables it and Suwayomi requires at least 6 otherwise.
                    "globalUpdateInterval" => value
                        .as_f64()
                        .is_some_and(|n| n == 0.0 || (6.0..=168.0).contains(&n)),
                    _ => false,
                };
                if settings.is_empty() || !settings.iter().all(|(key, value)| valid(key, value)) {
                    return Err("Ajustes del servidor no validos".into());
                }
                (
                    "setSettings",
                    "SetSettingsInput",
                    serde_json::json!({"settings":input["settings"]}),
                )
            }
            "chapters.update" => {
                Self::validate_positive_ids(&input["ids"], 500)?;
                let patch = input
                    .get("patch")
                    .and_then(Value::as_object)
                    .ok_or("Cambio de capitulo no valido")?;
                if patch.is_empty()
                    || patch.keys().any(|key| {
                        !["isRead", "isBookmarked", "lastPageRead"].contains(&key.as_str())
                    })
                    || patch.get("isRead").is_some_and(|value| !value.is_boolean())
                    || patch
                        .get("isBookmarked")
                        .is_some_and(|value| !value.is_boolean())
                    || patch.get("lastPageRead").is_some_and(|value| {
                        value.as_i64().is_none_or(|n| !(-1..=10000).contains(&n))
                    })
                {
                    return Err("Cambio de capitulo no valido".into());
                }
                (
                    "updateChapters",
                    "UpdateChaptersInput",
                    serde_json::json!({"ids":input["ids"],"patch":input["patch"]}),
                )
            }
            "library.update" => {
                let mut safe = serde_json::Map::new();
                if let Some(categories) = input.get("categories") {
                    Self::validate_positive_ids(categories, 100)?;
                    safe.insert("categories".into(), categories.clone());
                }
                ("updateLibrary", "UpdateLibraryInput", Value::Object(safe))
            }
            "library.stopUpdate" => ("updateStop", "UpdateStopInput", serde_json::json!({})),
            "downloads.enqueue" => {
                Self::validate_positive_ids(&input["ids"], 500)?;
                (
                    "enqueueChapterDownloads",
                    "EnqueueChapterDownloadsInput",
                    serde_json::json!({"ids":input["ids"]}),
                )
            }
            "downloads.dequeue" => {
                Self::validate_positive_ids(&input["ids"], 500)?;
                (
                    "dequeueChapterDownloads",
                    "DequeueChapterDownloadsInput",
                    serde_json::json!({"ids":input["ids"]}),
                )
            }
            "downloads.delete" => {
                Self::validate_positive_ids(&input["ids"], 500)?;
                (
                    "deleteDownloadedChapters",
                    "DeleteDownloadedChaptersInput",
                    serde_json::json!({"ids":input["ids"]}),
                )
            }
            "track.loginOAuth" => {
                let id = Self::positive_id(input, "trackerId")?;
                let url = input["callbackUrl"].as_str().filter(|s| s.len() <= 8192 && s.contains("://"))
                    .ok_or("Seguimiento no válido")?;
                ("loginTrackerOAuth", "LoginTrackerOAuthInput", serde_json::json!({"trackerId":id,"callbackUrl":url}))
            }
            "track.login" => {
                let id = Self::positive_id(input, "trackerId")?;
                let text = |key: &str| input[key].as_str().filter(|s| !s.is_empty() && s.len() <= 512).ok_or("Indica usuario y contraseña");
                ("loginTrackerCredentials", "LoginTrackerCredentialsInput",
                    serde_json::json!({"trackerId":id,"username":text("username")?,"password":text("password")?}))
            }
            "track.logout" => ("logoutTracker", "LogoutTrackerInput",
                serde_json::json!({"trackerId":Self::positive_id(input, "trackerId")?})),
            // Saving a read chapter does not reach the sites by itself: the server waits to be asked.
            // Which other source completes a work. The key is fixed: nothing else can be written here.
            "manga.loan" => {
                let value = input["value"].as_str()
                    .filter(|text| text.len() <= 1024 && serde_json::from_str::<Value>(text).is_ok_and(|v| v.is_object()))
                    .ok_or("Manga no valido")?;
                ("setMangaMeta", "SetMangaMetaInput", serde_json::json!({"meta":{
                    "mangaId":Self::positive_id(input, "mangaId")?,"key":"ohara.loan","value":value}}))
            }
            "track.progress" => ("trackProgress", "TrackProgressInput",
                serde_json::json!({"mangaId":Self::positive_id(input, "mangaId")?})),
            "track.bind" => {
                // Long ids travel as strings.
                let remote = input["remoteId"].as_str().filter(|s| s.parse::<i64>().is_ok_and(|n| n > 0))
                    .ok_or("Seguimiento no válido")?;
                ("bindTrack", "BindTrackInput", serde_json::json!({
                    "mangaId":Self::positive_id(input, "mangaId")?,
                    "trackerId":Self::positive_id(input, "trackerId")?,
                    "remoteId":remote}))
            }
            // The entry on the remote site is always kept.
            "track.unbind" => ("unbindTrack", "UnbindTrackInput",
                serde_json::json!({"recordId":Self::positive_id(input, "recordId")?,"deleteRemoteTrack":false})),
            "track.update" => {
                let mut safe = serde_json::Map::new();
                safe.insert("recordId".into(), Self::positive_id(input, "recordId")?.into());
                for (key, value) in input.as_object().ok_or("Seguimiento no válido")? {
                    let valid = match key.as_str() {
                        "recordId" => continue,
                        "status" => value.as_i64().is_some_and(|n| (0..1000).contains(&n)),
                        "lastChapterRead" => value.as_f64().is_some_and(|n| (0.0..=100000.0).contains(&n)),
                        "scoreString" => value.as_str().is_some_and(|s| s.len() <= 16),
                        _ => false,
                    };
                    if !valid { return Err("Seguimiento no válido".into()); }
                    safe.insert(key.clone(), value.clone());
                }
                if safe.len() < 2 { return Err("Seguimiento no válido".into()); }
                ("updateTrack", "UpdateTrackInput", Value::Object(safe))
            }
            _ => return Err("Accion Suwayomi no permitida".into()),
        };
        let query = format!("mutation OharaUserAction($input: {input_type}!) {{ {field}(input: $input) {{ __typename }} }}");
        let variables = serde_json::json!({"input": safe_input});
        Ok((query, variables))
    }

    pub async fn execute_user_action(&self, action: &str, input: &Value) -> Result<Value, String> {
        let (query, variables) = Self::prepare_user_action(action, input)?;
        self.graphql(&query, Some(&variables)).await
    }

    pub async fn fetch_manga_chapters(&self, manga_id: i32) -> Result<Value, String> {
        if manga_id <= 0 {
            return Err("Manga no válido".into());
        }
        let vars =
            serde_json::json!({"input":{"id":manga_id,"fetchManga":true,"fetchChapters":true}});
        self.graphql_with_timeout("mutation FetchMangaAndChapters($input: FetchMangaAndChaptersInput!) { fetchMangaAndChapters(input: $input) { manga { id title url sourceId thumbnailUrl description author artist genre inLibrary unreadCount categories { nodes { id name isDefaultCategory } } } chapters { id name chapterNumber uploadDate pageCount isRead lastPageRead isDownloaded isBookmarked sourceOrder scanlator } } }", Some(&vars), Duration::from_secs(90)).await
    }

    pub async fn refresh_extensions(&self) -> Result<Value, String> {
        // Refresh on the server. Read catalog pages separately to avoid returning
        // thousands of rows over the mobile IPC channel after every mutation.
        self.graphql_with_timeout(
            "mutation FetchSuwayomiExtensions($input: FetchExtensionsInput!) { fetchExtensions(input: $input) { __typename } }",
            Some(&serde_json::json!({"input":{}})),
            Duration::from_secs(90),
        ).await
    }

    pub async fn extension_stores(&self) -> Result<Value, String> {
        self.graphql("query SuwayomiExtensionStores { extensionStores(first: 100) { totalCount nodes { indexUrl name badgeLabel contactWebsite isLegacy extensionListUrl } } }", None).await
    }

    pub async fn add_extension_store(&self, index_url: &str) -> Result<Value, String> {
        Self::validate_store_url(index_url)?;
        let profile = self.user_profile().await?;
        Self::require_permission(&profile, "MANAGE_EXTENSION_STORES")?;
        let vars = serde_json::json!({"input":{"indexUrl":index_url}});
        self.graphql_with_timeout("mutation AddSuwayomiExtensionStore($input: AddExtensionStoreInput!) { addExtensionStore(input: $input) { extensionStore { indexUrl name badgeLabel contactWebsite isLegacy extensionListUrl } } }", Some(&vars), Duration::from_secs(120)).await
    }

    pub async fn remove_extension_store(&self, index_url: &str) -> Result<Value, String> {
        Self::validate_store_url(index_url)?;
        let profile = self.user_profile().await?;
        Self::require_permission(&profile, "MANAGE_EXTENSION_STORES")?;
        let vars = serde_json::json!({"input":{"indexUrl":index_url}});
        self.graphql_with_timeout("mutation RemoveSuwayomiExtensionStore($input: RemoveExtensionStoreInput!) { removeExtensionStore(input: $input) { extensionStore { indexUrl name } } }", Some(&vars), Duration::from_secs(120)).await
    }

    pub async fn update_extension(
        &self,
        package_name: &str,
        action: &str,
    ) -> Result<Value, String> {
        if package_name.is_empty()
            || package_name.len() > 200
            || !package_name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_')
        {
            return Err("Identificador de extensión no válido".into());
        }
        let field = match action {
            "install" => "install",
            "update" => "update",
            "uninstall" => "uninstall",
            _ => return Err("Operación de extensión no válida".into()),
        };
        let profile = self.user_profile().await?;
        let permission = if action == "uninstall" {
            "UNINSTALL_EXTENSIONS"
        } else {
            "INSTALL_EXTENSIONS"
        };
        Self::require_permission(&profile, permission)?;
        let mut patch = serde_json::Map::new();
        patch.insert(field.to_string(), Value::Bool(true));
        let vars = serde_json::json!({"input":{"id":package_name,"patch":Value::Object(patch)}});
        self.graphql_with_timeout("mutation UpdateSuwayomiExtension($input: UpdateExtensionInput!) { updateExtension(input: $input) { extension { pkgName name versionName hasUpdate isInstalled isObsolete } } }", Some(&vars), Duration::from_secs(120)).await
    }

    pub async fn chapter_pages(&self, chapter_id: i32) -> Result<Value, String> {
        if chapter_id <= 0 {
            return Err("Capítulo no válido".into());
        }
        let variables = serde_json::json!({"input":{"chapterId":chapter_id}});
        self.graphql_with_timeout("mutation FetchChapterPages($input: FetchChapterPagesInput!) { fetchChapterPages(input: $input) { pages chapter { id pageCount } } }", Some(&variables), Duration::from_secs(90)).await
    }

    pub async fn save_progress(
        &self,
        chapter_id: i32,
        page: i32,
        done: bool,
    ) -> Result<Value, String> {
        if chapter_id <= 0 || !(-1..=10000).contains(&page) {
            return Err("Progreso no válido".into());
        }
        let variables = serde_json::json!({"input":{"id":chapter_id,"patch":{"lastPageRead":page,"isRead":done}}});
        self.graphql("mutation SaveReadingProgress($input: UpdateChapterInput!) { updateChapter(input: $input) { chapter { id lastPageRead isRead } } }", Some(&variables)).await
    }

    fn normalize_image_path(&self, raw: &str) -> Result<String, String> {
        if raw.is_empty() || raw.len() > 4096 || raw.contains('\0') || raw.contains('#') {
            return Err("Ruta de imagen de Suwayomi no válida".into());
        }
        let mut path = match Url::parse(raw) {
            Ok(url) if url.has_host() => {
                if !matches!(url.scheme(), "http" | "https")
                    || !url.username().is_empty()
                    || url.password().is_some()
                {
                    return Err("URL de imagen de Suwayomi no válida".into());
                }
                // Suwayomi can return URLs containing its own localhost/container host.
                // Only the validated API path is used; requests always go to the configured server.
                url.path().to_string()
            }
            _ => raw.split('?').next().unwrap_or_default().to_string(),
        };
        let prefix = self.base.path().trim_end_matches('/');
        if !prefix.is_empty() && (path == prefix || path.starts_with(&format!("{prefix}/"))) {
            path = path[prefix.len()..].to_string();
        }
        if !path.starts_with('/') {
            path.insert(0, '/');
        }
        let parts: Vec<&str> = path.split('/').filter(|part| !part.is_empty()).collect();
        let valid_id = |value: &str| {
            !value.is_empty()
                && value.len() <= 12
                && value.bytes().all(|byte| byte.is_ascii_digit())
        };
        let valid_extension_id = |value: &str| {
            !value.is_empty()
                && value.len() <= 200
                && value
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'))
                && value != "."
                && value != ".."
        };
        let valid = (parts.len() == 5
            && parts[0] == "api"
            && parts[1] == "v1"
            && matches!(parts[2], "manga" | "track")
            && valid_id(parts[3])
            && parts[4] == "thumbnail")
            || (parts.len() == 8
                && parts[0] == "api"
                && parts[1] == "v1"
                && parts[2] == "manga"
                && valid_id(parts[3])
                && parts[4] == "chapter"
                && valid_id(parts[5])
                && parts[6] == "page"
                && valid_id(parts[7]))
            || (parts.len() == 5
                && parts[0] == "api"
                && parts[1] == "v1"
                && parts[2] == "extension"
                && parts[3] == "icon"
                && valid_extension_id(parts[4]));
        if !valid {
            return Err("Ruta de imagen de Suwayomi no permitida".into());
        }
        Ok(format!("/{}", parts.join("/")))
    }

    pub async fn image(&self, path: &str) -> Result<(String, Vec<u8>), String> {
        let path = self.normalize_image_path(path)?;
        let url = self.url(&path)?;
        let mut request = self.http.get(url).timeout(Duration::from_secs(60));
        request = match &self.auth {
            Auth::None => request,
            Auth::Basic { username, password } => request.basic_auth(username, Some(password)),
            Auth::Bearer(token) => request.bearer_auth(token),
        };
        let response = request
            .send()
            .await
            .map_err(|_| "No se pudo cargar la imagen de Suwayomi")?;
        if response.status().is_redirection() {
            return Err("Redirección de imagen bloqueada".into());
        }
        if !response.status().is_success() {
            return Err(format!(
                "Suwayomi respondió ({})",
                response.status().as_u16()
            ));
        }
        let content_type = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        let mime = normalize_image_mime(content_type)
            .ok_or("Suwayomi no devolvió un formato de imagen permitido")?
            .to_string();
        let bytes = response
            .bytes()
            .await
            .map_err(|_| "Respuesta de imagen incompleta")?;
        if bytes.is_empty() || bytes.len() > 16 * 1024 * 1024 {
            return Err("Imagen de Suwayomi no válida o demasiado grande".into());
        }
        Ok((mime, bytes.to_vec()))
    }

    pub async fn graphql<T: DeserializeOwned>(
        &self,
        query: &str,
        variables: Option<&Value>,
    ) -> Result<T, String> {
        self.graphql_with_timeout(query, variables, Duration::from_secs(20))
            .await
    }

    async fn graphql_with_timeout<T: DeserializeOwned>(
        &self,
        query: &str,
        variables: Option<&Value>,
        timeout: Duration,
    ) -> Result<T, String> {
        if query.is_empty() || query.len() > 64 * 1024 || query.contains('\0') {
            return Err("Consulta GraphQL no válida".into());
        }
        let request = GraphqlRequest { query, variables };
        let mut builder = self.http.post(self.url("/api/graphql")?).json(&request);
        builder = match &self.auth {
            Auth::None => builder,
            Auth::Basic { username, password } => builder.basic_auth(username, Some(password)),
            Auth::Bearer(token) => builder.bearer_auth(token),
        };
        let response = builder
            .timeout(timeout)
            .send()
            .await
            .map_err(|error| if error.is_timeout() { "La fuente tardó demasiado en responder" } else { "No se pudo conectar con Suwayomi" })?;
        if response.status().is_redirection() {
            return Err(
                "Suwayomi intentó redirigir la conexión; se ha bloqueado por seguridad".into(),
            );
        }
        let status = response.status();
        let bytes = response
            .bytes()
            .await
            .map_err(|_| "Respuesta de Suwayomi incompleta")?;
        if bytes.len() > MAX_RESPONSE_BYTES {
            return Err("La respuesta de Suwayomi supera el límite permitido".into());
        }
        if status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN {
            return Err("Suwayomi rechazó la autenticación".into());
        }
        if !status.is_success() {
            return Err(format!("Suwayomi respondió ({})", status.as_u16()));
        }
        let payload: GraphqlResponse<T> = serde_json::from_slice(&bytes)
            .map_err(|_| "Suwayomi devolvió una respuesta GraphQL no válida")?;
        if let Some(errors) = payload.errors.filter(|items| !items.is_empty()) {
            return Err(errors
                .into_iter()
                .map(|error| error.message)
                .take(3)
                .collect::<Vec<_>>()
                .join("; "));
        }
        payload
            .data
            .ok_or_else(|| "Suwayomi no devolvió datos".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn server_settings_accept_only_the_closed_list() {
        let run = |settings: Value| {
            SuwayomiClient::prepare_user_action(
                "settings.server",
                &serde_json::json!({ "settings": settings }),
            )
        };
        assert!(run(serde_json::json!({"downloadAsCbz":true,"globalUpdateInterval":12})).is_ok());
        for rejected in [
            serde_json::json!({}),
            serde_json::json!({"authPassword":"x"}),
            serde_json::json!({"databaseUrl":"x"}),
            serde_json::json!({"port":80}),
            serde_json::json!({"downloadsPath":"/"}),
            serde_json::json!({"downloadAsCbz":true,"ip":"0.0.0.0"}),
            serde_json::json!({"downloadAsCbz":"yes"}),
            serde_json::json!({"globalUpdateInterval":1}),
            serde_json::json!({"maxSourcesInParallel":500}),
        ] {
            assert!(run(rejected.clone()).is_err(), "{rejected}");
        }
    }

    #[test]
    fn user_action_id_lists_are_bounded_and_positive() {
        assert!(
            SuwayomiClient::validate_positive_ids(&serde_json::json!([1, 2, 2147483647]), 3)
                .is_ok()
        );
        assert!(SuwayomiClient::validate_positive_ids(&serde_json::json!([]), 3).is_err());
        assert!(SuwayomiClient::validate_positive_ids(&serde_json::json!([0]), 3).is_err());
        assert!(SuwayomiClient::validate_positive_ids(&serde_json::json!([-1]), 3).is_err());
        assert!(
            SuwayomiClient::validate_positive_ids(&serde_json::json!([1, 2, 3, 4]), 3).is_err()
        );
    }

    #[test]
    fn bounded_user_actions_reject_arbitrary_operations_and_invalid_payloads() {
        use std::{
            future::Future,
            task::{Context, Poll, Waker},
        };
        fn poll_once<F: Future>(future: F) -> Poll<F::Output> {
            let waker = Waker::noop();
            let mut context = Context::from_waker(waker);
            Box::pin(future).as_mut().poll(&mut context)
        }
        let client = SuwayomiClient::new("http://127.0.0.1:1", Auth::None).unwrap();
        assert!(matches!(
            poll_once(client.execute_user_action("rawGraphql", &serde_json::json!({}))),
            Poll::Ready(Err(_))
        ));
        assert!(matches!(
            poll_once(
                client.execute_user_action("category.create", &serde_json::json!({"name":" "}))
            ),
            Poll::Ready(Err(_))
        ));
        assert!(matches!(
            poll_once(
                client.execute_user_action("downloads.delete", &serde_json::json!({"ids":[0]}))
            ),
            Poll::Ready(Err(_))
        ));
        assert!(matches!(
            poll_once(client.execute_user_action(
                "settings.user",
                &serde_json::json!({"userSettings":{"syncYomiApiKey":"secret"}})
            )),
            Poll::Ready(Err(_))
        ));
    }

    #[test]
    fn source_preference_requires_one_typed_change() {
        let prepare = |change: Value| SuwayomiClient::prepare_user_action(
            "source.preference",
            &serde_json::json!({"source":"1286073245950890830","change":change}),
        );
        let (query, vars) = prepare(serde_json::json!({"position":1,"switchState":false})).unwrap();
        assert!(query.contains("updateSourcePreference"));
        assert_eq!(vars["input"]["change"]["switchState"], false);
        assert!(prepare(serde_json::json!({"position":0,"switchState":1})).is_err());
        assert!(prepare(serde_json::json!({"position":-1,"listState":"high"})).is_err());
        assert!(prepare(serde_json::json!({"position":1,"editTextState":"x","listState":"x"})).is_err());
        assert!(prepare(serde_json::json!({"position":1,"multiSelectState":["a","b"]})).is_ok());
    }

    #[test]
    fn tracking_actions_are_bounded() {
        let run = |action: &str, input: Value| SuwayomiClient::prepare_user_action(action, &input);
        let (query, vars) = run("track.bind", serde_json::json!({"mangaId":1,"trackerId":2,"remoteId":"132214"})).unwrap();
        assert!(query.contains("bindTrack(input: $input) { __typename }"));
        assert_eq!(vars["input"]["remoteId"], "132214");
        let (query, sent) = run("manga.loan", serde_json::json!({"mangaId":8,"key":"other","value":"{\"fill\":true}"})).unwrap();
        assert!(query.contains("setMangaMeta(input: $input)"));
        assert_eq!(sent["input"], serde_json::json!({"meta":{"mangaId":8,"key":"ohara.loan","value":"{\"fill\":true}"}}));
        assert!(run("manga.loan", serde_json::json!({"mangaId":8,"value":"not json"})).is_err());
        assert!(run("manga.loan", serde_json::json!({"mangaId":0,"value":"{}"})).is_err());
        let (query, _) = run("track.progress", serde_json::json!({"mangaId":8})).unwrap();
        assert!(query.contains("TrackProgressInput!") && query.contains("trackProgress(input: $input)"));
        let (_, vars) = run("track.unbind", serde_json::json!({"recordId":4,"deleteRemoteTrack":true})).unwrap();
        assert_eq!(vars["input"]["deleteRemoteTrack"], false);
        assert!(run("track.update", serde_json::json!({"recordId":4,"status":1,"lastChapterRead":12.5,"scoreString":"8"})).is_ok());
        for (action, input) in [
            ("track.bind", serde_json::json!({"mangaId":1,"trackerId":2,"remoteId":"x"})),
            ("track.bind", serde_json::json!({"mangaId":0,"trackerId":2,"remoteId":"1"})),
            ("track.update", serde_json::json!({"recordId":4})),
            ("track.update", serde_json::json!({"recordId":4,"unbind":true})),
            ("track.login", serde_json::json!({"trackerId":3,"username":"","password":"x"})),
            ("track.loginOAuth", serde_json::json!({"trackerId":1,"callbackUrl":"nope"})),
            ("track.logout", serde_json::json!({})),
            ("track.progress", serde_json::json!({"mangaId":0})),
        ] { assert!(run(action, input).is_err(), "{action}"); }
    }

    #[test]
    fn known_user_actions_build_only_expected_graphql_mutations() {
        let cases = [
            (
                "category.create",
                serde_json::json!({"name":"Shelf"}),
                "createCategory",
            ),
            (
                "category.rename",
                serde_json::json!({"id":4,"patch":{"name":"Shelf 2"}}),
                "updateCategory",
            ),
            (
                "category.delete",
                serde_json::json!({"categoryId":4}),
                "deleteCategory",
            ),
            (
                "manga.categories",
                serde_json::json!({"id":9,"patch":{"addToCategories":[4]}}),
                "updateMangaCategories",
            ),
            (
                "settings.user",
                serde_json::json!({"userSettings":{"updateMangas":true}}),
                "setUserSettings",
            ),
            (
                "chapters.update",
                serde_json::json!({"ids":[3],"patch":{"isRead":true}}),
                "updateChapters",
            ),
            ("library.update", serde_json::json!({}), "updateLibrary"),
            ("library.stopUpdate", serde_json::json!({}), "updateStop"),
            (
                "downloads.enqueue",
                serde_json::json!({"ids":[3]}),
                "enqueueChapterDownloads",
            ),
            (
                "downloads.dequeue",
                serde_json::json!({"ids":[3]}),
                "dequeueChapterDownloads",
            ),
            (
                "downloads.delete",
                serde_json::json!({"ids":[3]}),
                "deleteDownloadedChapters",
            ),
        ];
        for (action, input, field) in cases {
            let (query, variables) = SuwayomiClient::prepare_user_action(action, &input).unwrap();
            assert!(query.contains(&format!("{{ {field}(input: $input)")));
            assert_eq!(
                variables["input"],
                match action {
                    "category.rename" => serde_json::json!({"id":4,"patch":{"name":"Shelf 2"}}),
                    "category.delete" => serde_json::json!({"categoryId":4}),
                    "category.create" => serde_json::json!({"name":"Shelf"}),
                    "manga.categories" =>
                        serde_json::json!({"id":9,"patch":{"addToCategories":[4]}}),
                    "settings.user" => serde_json::json!({"userSettings":{"updateMangas":true}}),
                    "chapters.update" => serde_json::json!({"ids":[3],"patch":{"isRead":true}}),
                    "downloads.enqueue" | "downloads.dequeue" | "downloads.delete" =>
                        serde_json::json!({"ids":[3]}),
                    _ => serde_json::json!({}),
                }
            );
        }
    }

    #[test]
    fn bulk_chapter_updates_are_bounded_and_keep_the_explicit_patch() {
        let ids: Vec<i32> = (1..=500).collect();
        let input = serde_json::json!({"ids":ids,"patch":{"isRead":true}});
        let (query, variables) = SuwayomiClient::prepare_user_action("chapters.update", &input).unwrap();
        assert!(query.contains("updateChapters(input: $input)"));
        assert_eq!(variables["input"]["ids"].as_array().unwrap().len(), 500);
        assert_eq!(variables["input"]["patch"], serde_json::json!({"isRead":true}));

        let too_many: Vec<i32> = (1..=501).collect();
        let input = serde_json::json!({"ids":too_many,"patch":{"isRead":true}});
        assert!(SuwayomiClient::prepare_user_action("chapters.update", &input).is_err());
    }

    #[test]
    fn normalizes_common_jpg_mime_alias_and_rejects_non_images() {
        assert_eq!(normalize_image_mime("image/jpg"), Some("image/jpeg"));
        assert_eq!(
            normalize_image_mime("Image/JPEG; charset=binary"),
            Some("image/jpeg")
        );
        assert_eq!(normalize_image_mime("image/webp"), Some("image/webp"));
        assert_eq!(normalize_image_mime("text/html"), None);
        assert_eq!(normalize_image_mime("application/octet-stream"), None);
    }

    #[test]
    fn validates_source_filter_changes_without_accepting_arbitrary_input() {
        assert!(validate_source_filter_changes(&serde_json::json!([
            {"position": 0, "selectState": 2},
            {"position": 1, "textState": "author"},
            {"position": 2, "sortState": {"ascending": false, "index": 1}},
            {"position": 3, "groupChange": {"position": 0, "triState": "INCLUDE"}}
        ]))
        .is_ok());
        assert!(validate_source_filter_changes(
            &serde_json::json!([{"position": 0, "triState": "INVALID"}])
        )
        .is_err());
        assert!(validate_source_filter_changes(
            &serde_json::json!([{"position": 0, "query": "injected"}])
        )
        .is_err());
        assert!(validate_source_filter_changes(
            &serde_json::json!([{"position": 0, "textState": "x".repeat(501)}])
        )
        .is_err());
        assert!(validate_source_filter_changes(
            &serde_json::json!({"position": 0, "selectState": 1})
        )
        .is_err());
    }

    #[test]
    fn validates_server_urls_and_preserves_subpaths() {
        let client = SuwayomiClient::new("https://reader.example/suwayomi/", Auth::None).unwrap();
        assert_eq!(
            client.version_url().unwrap().as_str(),
            "https://reader.example/suwayomi/api/graphql"
        );
        assert!(SuwayomiClient::new("file:///tmp", Auth::None).is_err());
        assert!(SuwayomiClient::new("https://user:pass@example.org", Auth::None).is_err());
        assert!(SuwayomiClient::new("http://reader.example/?key=x", Auth::None).is_err());
    }

    #[test]
    fn normalizes_suwayomi_image_urls_to_configured_server_paths() {
        let client = SuwayomiClient::new("https://reader.example/suwayomi", Auth::None).unwrap();
        assert_eq!(
            client.normalize_image_path("/api/v1/track/2/thumbnail").unwrap(),
            "/api/v1/track/2/thumbnail"
        );
        assert!(client.normalize_image_path("/api/v1/track/x/thumbnail").is_err());
        assert_eq!(
            client
                .normalize_image_path("/api/v1/manga/12/thumbnail")
                .unwrap(),
            "/api/v1/manga/12/thumbnail"
        );
        assert_eq!(
            client
                .normalize_image_path(
                    "/api/v1/extension/icon/eu.kanade.tachiyomi.extension.es.kazokuden"
                )
                .unwrap(),
            "/api/v1/extension/icon/eu.kanade.tachiyomi.extension.es.kazokuden"
        );
        assert!(client
            .normalize_image_path("/api/v1/extension/icon/../../admin")
            .is_err());
        assert_eq!(
            client
                .normalize_image_path("http://localhost:4567/api/v1/manga/12/thumbnail?width=240")
                .unwrap(),
            "/api/v1/manga/12/thumbnail"
        );
        assert_eq!(
            client
                .normalize_image_path(
                    "https://reader.example/suwayomi/api/v1/manga/12/chapter/34/page/0"
                )
                .unwrap(),
            "/api/v1/manga/12/chapter/34/page/0"
        );
        assert!(client
            .normalize_image_path("https://reader.example/api/v1/manga/12/chapter/34/page/0")
            .is_ok());
        assert!(client
            .normalize_image_path("https://reader.example/api/v1/manga/12/chapter/34/page/0")
            .unwrap()
            .contains("/api/v1/"));
        assert!(client
            .normalize_image_path("http://attacker.example/api/v1/manga/12/thumbnail")
            .is_ok());
        assert!(client
            .normalize_image_path("https://reader.example/api/v1/manga/12/../../admin")
            .is_err());
        assert!(client
            .normalize_image_path("/api/v1/manga/12/chapter/no/page/0")
            .is_err());
        assert!(client.normalize_image_path("file:///tmp/cover").is_err());
    }

    #[test]
    fn repository_urls_reject_http_credentials_and_private_hosts() {
        assert!(SuwayomiClient::validate_store_url(
            "https://raw.githubusercontent.com/user/repo/index.min.json"
        )
        .is_ok());
        assert!(SuwayomiClient::validate_store_url("http://example.org/repo.json").is_err());
        assert!(SuwayomiClient::validate_store_url("https://127.0.0.1/repo.json").is_err());
        assert!(
            SuwayomiClient::validate_store_url("https://user:pass@example.org/repo.json").is_err()
        );
        assert!(
            SuwayomiClient::validate_store_url("https://example.org/repo.json?next=1").is_err()
        );
    }

    #[test]
    fn permission_gate_allows_admin_and_explicit_grant_only() {
        let admin = serde_json::json!({"user":{"roles":["ADMIN"],"permissions":[]}});
        let permitted = serde_json::json!({"user":{"roles":["USER"],"permissions":["MANAGE_EXTENSION_STORES"]}});
        let denied = serde_json::json!({"user":{"roles":["USER"],"permissions":[]}});
        assert!(SuwayomiClient::require_permission(&admin, "MANAGE_EXTENSION_STORES").is_ok());
        assert!(SuwayomiClient::require_permission(&permitted, "MANAGE_EXTENSION_STORES").is_ok());
        assert!(SuwayomiClient::require_permission(&denied, "MANAGE_EXTENSION_STORES").is_err());
    }

    #[test]
    fn graphql_response_errors_are_structured() {
        let response: GraphqlResponse<Value> =
            serde_json::from_str(r#"{"errors":[{"message":"bad query"}]}"#).unwrap();
        assert_eq!(response.errors.unwrap()[0].message, "bad query");
    }
}
