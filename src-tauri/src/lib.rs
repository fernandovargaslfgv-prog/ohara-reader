use base64::{engine::general_purpose::STANDARD, Engine};
use ohara_suwayomi_client::{Auth as SuwayomiAuth, SuwayomiClient, TokenBundle};
use serde::Serialize;
use serde_json::Value;
#[cfg(target_os = "android")]
use keyring;
#[cfg(not(target_os = "android"))]
use keyring;
use sha2::{Digest, Sha256};
use tauri::Manager;
use std::fs;
use std::path::PathBuf;

const SERVICE: &str = "app.ohara.reader";
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImageResult {
    mime_type: String,
    base64: String,
}

async fn suwayomi_client(server_url: &str) -> Result<(SuwayomiClient, keyring::Entry), String> {
    let entry = keyring::Entry::new(SERVICE, &format!("suwayomi:{server_url}"))
        .map_err(|_| "Almacén seguro del sistema no disponible")?;
    let raw = entry
        .get_password()
        .map_err(|_| "Conecta primero con Suwayomi")?;
    if raw == "anonymous" {
        return Ok((SuwayomiClient::new(server_url, SuwayomiAuth::None)?,entry));
    }
    if let Some(basic) = raw.strip_prefix("basic:") {
        let (username,password): (String,String) = serde_json::from_str(basic).map_err(|_| "Sesión inválida")?;
        return Ok((SuwayomiClient::new(server_url, SuwayomiAuth::Basic{username,password})?,entry));
    }
    let mut tokens: TokenBundle =
        serde_json::from_str(&raw).map_err(|_| "Sesión Suwayomi guardada no válida")?;
    if tokens.needs_refresh() {
        let anonymous = SuwayomiClient::new(server_url, SuwayomiAuth::None)?;
        tokens = anonymous
            .refresh(&tokens.refresh_token)
            .await
            .map_err(|_| "La sesión Suwayomi ha caducado; vuelve a iniciar sesión")?;
        entry
            .set_password(
                &serde_json::to_string(&tokens).map_err(|_| "No se pudo guardar la sesión")?,
            )
            .map_err(|_| "No se pudo renovar la sesión segura")?;
    }
    let client = SuwayomiClient::new(server_url, SuwayomiAuth::Bearer(tokens.access_token))?;
    Ok((client, entry))
}

#[tauri::command]
async fn connect_suwayomi(
    server_url: String,
    username: String,
    password: String,
) -> Result<Value, String> {
    let anonymous = SuwayomiClient::new(&server_url, SuwayomiAuth::None)?;
    let (data,secret) = if username.is_empty() && password.is_empty() {
        let about=anonymous.about().await?;
        anonymous.graphql::<Value>("query { mangas(first:1){totalCount} }",None).await?;
        (about,"anonymous".to_string())
    } else {
        if username.trim().is_empty() || password.is_empty() || username.len()>128 || password.len()>512 {
            return Err("Indica usuario y contraseña".into());
        }
        match anonymous.login(&username,&password).await {
            Ok(tokens) => {
                let client=SuwayomiClient::new(&server_url,SuwayomiAuth::Bearer(tokens.access_token.clone()))?;
                (client.about().await?,serde_json::to_string(&tokens).map_err(|_|"Sesión inválida")?)
            }
            Err(_) => {
                let client=SuwayomiClient::new(&server_url,SuwayomiAuth::Basic{username:username.clone(),password:password.clone()})?;
                client.graphql::<Value>("query { mangas(first:1){totalCount} }",None).await?;
                (client.about().await?,format!("basic:{}",serde_json::to_string(&(username,password)).map_err(|_|"Sesión inválida")?))
            }
        }
    };
    if data
        .get("aboutServer")
        .and_then(|server| server.get("version"))
        .and_then(Value::as_str)
        .is_none()
    {
        return Err("Suwayomi no devolvió su versión".into());
    }
    let entry = keyring::Entry::new(SERVICE, &format!("suwayomi:{server_url}"))
        .map_err(|_| "Almacén seguro del sistema no disponible")?;
    entry
        .set_password(&secret)
        .map_err(|_| "No se pudo guardar la sesión segura de Suwayomi")?;
    Ok(data)
}

// The background check for new chapters runs without the app; it gets a renewal token, never the password,
// in the private directory that Android leaves out of backups.
fn alerts_file(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    use tauri::Manager;
    let dir = app.path().app_data_dir().map_err(|_| "No se pudo abrir el almacenamiento")?.join("no_backup");
    std::fs::create_dir_all(&dir).map_err(|_| "No se pudo abrir el almacenamiento")?;
    Ok(dir.join("chapter-alerts.json"))
}

#[tauri::command]
async fn chapter_alerts_session(app: tauri::AppHandle, server_url: String, enabled: bool) -> Result<(), String> {
    let file = alerts_file(&app)?;
    if !enabled {
        let _ = std::fs::remove_file(file);
        return Ok(());
    }
    let (_, entry) = suwayomi_client(&server_url).await?;
    let raw = entry.get_password().map_err(|_| "Conecta primero con Suwayomi")?;
    let token = if raw == "anonymous" {
        None
    } else if raw.starts_with("basic:") {
        return Err("Los avisos no admiten autenticación básica".into());
    } else {
        Some(serde_json::from_str::<TokenBundle>(&raw).map_err(|_| "Sesión Suwayomi guardada no válida")?.refresh_token)
    };
    let data = serde_json::json!({"url": server_url, "refreshToken": token});
    std::fs::write(file, data.to_string()).map_err(|_| "No se pudo activar los avisos".into())
}

#[tauri::command]
fn disconnect_suwayomi(app: tauri::AppHandle, server_url: String) -> Result<(), String> {
    if let Ok(file) = alerts_file(&app) {
        let _ = std::fs::remove_file(file);
    }
    let entry = keyring::Entry::new(SERVICE, &format!("suwayomi:{server_url}"))
        .map_err(|_| "Almacén seguro del sistema no disponible")?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("No se pudo quitar la sesión de Suwayomi".into()),
    }
}

#[tauri::command]
async fn suwayomi_graphql(
    server_url: String,
    query: String,
    variables: Option<Value>,
) -> Result<Value, String> {
    let operation = query.trim_start();
    if !(operation.starts_with("query") || operation.starts_with('{'))
        || operation.len() > 64 * 1024
        || operation.contains('\0')
    {
        return Err("Solo se permiten consultas GraphQL de lectura".into());
    }
    let (client, _) = suwayomi_client(&server_url).await?;
    client.graphql(&query, variables.as_ref()).await
}

#[tauri::command]
async fn suwayomi_action(server_url: String, action: String, input: Value) -> Result<Value, String> {
    let (client, _) = suwayomi_client(&server_url).await?;
    client.execute_user_action(&action, &input).await
}

#[tauri::command]
async fn suwayomi_chapter_pages(server_url: String, chapter_id: i32) -> Result<Value, String> {
    let (client, _) = suwayomi_client(&server_url).await?;
    client.chapter_pages(chapter_id).await
}

#[tauri::command]
async fn suwayomi_progress(
    server_url: String,
    chapter_id: i32,
    page: i32,
    done: bool,
) -> Result<Value, String> {
    let (client, _) = suwayomi_client(&server_url).await?;
    client.save_progress(chapter_id, page, done).await
}

#[tauri::command]
async fn wait_ms(ms: u64) {
    tokio::time::sleep(std::time::Duration::from_millis(ms.min(60_000))).await;
}

#[tauri::command]
async fn reader_image(server_url: String, path: String) -> Result<tauri::ipc::Response, String> {
    let (client, _) = suwayomi_client(&server_url).await?;
    let (mime, bytes) = client.image(&path).await?;
    if !mime.starts_with("image/") { return Err("Invalid image".into()); }
    let mut packet = mime.into_bytes();
    packet.push(0);
    packet.extend_from_slice(&bytes);
    Ok(tauri::ipc::Response::new(packet))
}

#[tauri::command]
async fn suwayomi_image(server_url: String, path: String) -> Result<ImageResult, String> {
    let (client, _) = suwayomi_client(&server_url).await?;
    let (mime_type, bytes) = client.image(&path).await?;
    Ok(ImageResult {
        mime_type,
        base64: STANDARD.encode(bytes),
    })
}

#[tauri::command]
async fn suwayomi_browse(
    server_url: String,
    source_id: String,
    kind: String,
    page: u32,
    query: Option<String>,
    filters: Option<Value>,
) -> Result<Value, String> {
    let (client, _) = suwayomi_client(&server_url).await?;
    client
        .browse_source_with_filters(&source_id, &kind, page, query.as_deref(), filters.as_ref())
        .await
}

#[tauri::command]
async fn suwayomi_user(server_url: String) -> Result<Value, String> {
    let (client, _) = suwayomi_client(&server_url).await?;
    client.user_profile().await
}

#[tauri::command]
async fn suwayomi_library_update(
    server_url: String,
    manga_id: i32,
    in_library: bool,
) -> Result<Value, String> {
    let (client, _) = suwayomi_client(&server_url).await?;
    client.update_manga_library(manga_id, in_library).await
}

#[tauri::command]
async fn suwayomi_fetch_manga(server_url: String, manga_id: i32) -> Result<Value, String> {
    let (client, _) = suwayomi_client(&server_url).await?;
    client.fetch_manga_chapters(manga_id).await
}

#[tauri::command]
async fn suwayomi_extensions(
    server_url: String,
    action: String,
    index_url: Option<String>,
    package_name: Option<String>,
) -> Result<Value, String> {
    let (client, _) = suwayomi_client(&server_url).await?;
    match action.as_str() {
        "refresh" => client.refresh_extensions().await,
        "stores" => client.extension_stores().await,
        "addStore" => {
            client
                .add_extension_store(index_url.as_deref().ok_or("Falta la URL del repositorio")?)
                .await
        }
        "removeStore" => {
            client
                .remove_extension_store(index_url.as_deref().ok_or("Falta la URL del repositorio")?)
                .await
        }
        "install" | "update" | "uninstall" => {
            client
                .update_extension(
                    package_name.as_deref().ok_or("Falta la extensión")?,
                    &action,
                )
                .await
        }
        _ => Err("Operación de extensiones no válida".into()),
    }
}

// One bounded slice per invocation. The foreground scheduler advances each source independently.
#[tauri::command]
async fn discover_today(server_url:String, source_id:String, page:u32, offset:usize, start:i64, end:i64) -> Result<Value,String> {
    let (client,_) = suwayomi_client(&server_url).await?;
    let result=client.browse_source(&source_id,"LATEST",page,None).await?;
    let catalog=&result["fetchSourceManga"];
    let rows=catalog["mangas"].as_array().ok_or("Catálogo no disponible")?;
    let mut items=Vec::new();
    let mut failed=0;
    for candidate in rows.iter().skip(offset).take(3) {
        let Some(id)=candidate["id"].as_i64().and_then(|n|i32::try_from(n).ok()) else {continue};
        let Ok(data)=client.fetch_manga_chapters(id).await else {failed+=1;break};
        let details=&data["fetchMangaAndChapters"];
        let Some(chapters)=details["chapters"].as_array() else {continue};
        if let Some(chapter)=chapters.iter().filter_map(|c|{
            let raw=c["uploadDate"].as_i64().or_else(||c["uploadDate"].as_str()?.parse().ok())?;
            let ms=if raw<10_000_000_000 {raw.checked_mul(1000)?} else {raw};
            (start<=ms && ms<end).then_some((ms,c))
        }).max_by(|a,b|a.0.cmp(&b.0).then_with(||a.1["chapterNumber"].as_f64().partial_cmp(&b.1["chapterNumber"].as_f64()).unwrap_or(std::cmp::Ordering::Equal))) {
            items.push(serde_json::json!({"manga":details["manga"],"chapter":chapter.1,"time":chapter.0}));
        }
    }
    Ok(serde_json::json!({"items":items,"failed":failed,"count":rows.len(),"more":catalog["hasNextPage"]}))
}

fn offline_root(app: &tauri::AppHandle) -> Result<PathBuf,String> {
    let root=app.path().app_local_data_dir().map_err(|_|"No se encontró el almacenamiento privado")?.join("offline-v1");
    fs::create_dir_all(&root).map_err(|_|"No se pudo crear el almacén offline")?; Ok(root)
}
fn offline_dir(app:&tauri::AppHandle,id:&str)->Result<PathBuf,String>{
    if id.is_empty()||id.len()>2048{return Err("Identificador offline no válido".into())}
    let hash=Sha256::digest(id.as_bytes()).iter().map(|b|format!("{b:02x}")).collect::<String>();
    Ok(offline_root(app)?.join(hash))
}
fn read_offline_manifest(dir:&PathBuf)->Result<Value,String>{
    let bytes=fs::read(dir.join("manifest.json")).map_err(|_|"No se encontró el capítulo offline")?;
    serde_json::from_slice(&bytes).map_err(|_|"Manifiesto offline dañado".into())
}
fn safe_offline_owner(manifest:&Value, owner:&str)->Result<(),String>{
    if owner.is_empty()||manifest.get("ownerId").and_then(Value::as_str)!=Some(owner){return Err("El capítulo pertenece a otra cuenta".into())} Ok(())
}
#[tauri::command]
fn offline_chapter_begin(app:tauri::AppHandle,owner_id:String,manifest:Value)->Result<(),String>{
    let id=manifest.get("id").and_then(Value::as_str).ok_or("Manifiesto no válido")?;
    if manifest.get("ownerId").and_then(Value::as_str)!=Some(owner_id.as_str()){return Err("Propietario no válido".into())}
    let pages=manifest.get("pageCount").and_then(Value::as_u64).ok_or("Número de páginas no válido")?;
    if pages==0||pages>2000||id.len()>2048{return Err("Límites offline excedidos".into())}
    let dir=offline_dir(&app,id)?;fs::create_dir_all(&dir).map_err(|_|"No se pudo preparar el capítulo")?;
    let manifest_path=dir.join("manifest.json");
    if manifest_path.exists(){let previous=read_offline_manifest(&dir)?;safe_offline_owner(&previous,&owner_id)?;}
    let temp=dir.join("manifest.tmp");fs::write(&temp,serde_json::to_vec(&manifest).map_err(|_|"Manifiesto no válido")?).map_err(|_|"No se pudo guardar el manifiesto")?;
    fs::rename(temp,manifest_path).map_err(|_|"No se pudo confirmar el manifiesto")?;Ok(())
}
fn valid_offline_raster(mime:&str,bytes:&[u8])->bool{match mime{"image/jpeg"=>bytes.starts_with(&[0xff,0xd8,0xff]),"image/png"=>bytes.starts_with(b"\x89PNG\r\n\x1a\n"),"image/gif"=>bytes.starts_with(b"GIF87a")||bytes.starts_with(b"GIF89a"),"image/webp"=>bytes.len()>=12&&&bytes[0..4]==b"RIFF"&&&bytes[8..12]==b"WEBP","image/bmp"=>bytes.starts_with(b"BM"),"image/avif"=>bytes.len()>=12&&&bytes[4..12]==b"ftypavif",_=>false}}
#[tauri::command]
fn offline_page_put(app:tauri::AppHandle,id:String,owner_id:String,index:u64,base64:String,mime:String,sha256:String)->Result<(),String>{
    if index>1999||base64.len()>36*1024*1024||!mime.starts_with("image/"){return Err("Página excede los límites permitidos".into())}
    let dir=offline_dir(&app,&id)?;let mut m=read_offline_manifest(&dir)?;safe_offline_owner(&m,&owner_id)?;
    if m.get("status").and_then(Value::as_str)!=Some("downloading")||index>=m["pageCount"].as_u64().unwrap_or(0){return Err("Descarga no activa".into())}
    let bytes=STANDARD.decode(base64).map_err(|_|"Página codificada no válida")?;if bytes.is_empty()||bytes.len()>25*1024*1024||!valid_offline_raster(&mime,&bytes){return Err("Página excede límites o el formato de imagen no coincide".into())}
    let actual=Sha256::digest(&bytes).iter().map(|b|format!("{b:02x}")).collect::<String>();if actual!=sha256{return Err("La verificación de la página falló".into())}
    let used=m["pages"].as_array().into_iter().flatten().filter(|p|p["index"].as_u64()!=Some(index)).map(|p|p["bytes"].as_u64().unwrap_or(0)).sum::<u64>();if used.saturating_add(bytes.len() as u64)>2*1024*1024*1024{return Err("El capítulo supera el límite de 2 GiB".into())}
    let tmp=dir.join(format!("page-{index}.tmp"));fs::write(&tmp,&bytes).map_err(|_|"No hay espacio o no se pudo guardar la página")?;fs::rename(tmp,dir.join(format!("page-{index}.bin"))).map_err(|_|"No se pudo confirmar la página")?;
    let pages=m["pages"].as_array_mut().ok_or("Índice de páginas dañado")?;pages.retain(|p|p["index"].as_u64()!=Some(index));pages.push(serde_json::json!({"index":index,"mime":mime,"bytes":bytes.len(),"sha256":actual}));pages.sort_by_key(|p|p["index"].as_u64().unwrap_or(u64::MAX));m["updatedAt"]=serde_json::json!(chrono_free_now());
    fs::write(dir.join("manifest.tmp"),serde_json::to_vec(&m).map_err(|_|"Manifiesto no válido")?).map_err(|_|"No se pudo guardar el índice")?;fs::rename(dir.join("manifest.tmp"),dir.join("manifest.json")).map_err(|_|"No se pudo confirmar el índice")?;Ok(())
}
fn chrono_free_now()->String{use std::time::{SystemTime,UNIX_EPOCH};SystemTime::now().duration_since(UNIX_EPOCH).map(|d|d.as_secs().to_string()).unwrap_or_default()}
#[tauri::command]
fn offline_chapter_get(app:tauri::AppHandle,id:String,owner_id:String)->Result<Option<Value>,String>{let dir=offline_dir(&app,&id)?;if !dir.exists(){return Ok(None)}let manifest=read_offline_manifest(&dir)?;safe_offline_owner(&manifest,&owner_id)?;Ok(Some(manifest))}
#[tauri::command]
fn offline_chapters_list(app:tauri::AppHandle,owner_id:String)->Result<Vec<Value>,String>{let root=offline_root(&app)?;let mut out=Vec::new();for entry in fs::read_dir(root).map_err(|_|"No se pudo consultar descargas")?{let entry=entry.map_err(|_|"No se pudo consultar descargas")?;if let Ok(m)=read_offline_manifest(&entry.path()){if m.get("ownerId").and_then(Value::as_str)==Some(owner_id.as_str()){out.push(m)}}}Ok(out)}
#[tauri::command]
fn offline_page_get(app:tauri::AppHandle,id:String,owner_id:String,index:u64)->Result<Value,String>{if index>1999{return Err("Página no válida".into())}let dir=offline_dir(&app,&id)?;let m=read_offline_manifest(&dir)?;safe_offline_owner(&m,&owner_id)?;if m.get("status").and_then(Value::as_str)!=Some("complete"){return Err("Capítulo offline incompleto".into())}let meta=m["pages"].as_array().and_then(|a|a.iter().find(|p|p["index"].as_u64()==Some(index))).ok_or("Página no encontrada")?;let bytes=fs::read(dir.join(format!("page-{index}.bin"))).map_err(|_|"No se pudo leer la página offline")?;let digest=Sha256::digest(&bytes).iter().map(|b|format!("{b:02x}")).collect::<String>();if meta["sha256"].as_str()!=Some(digest.as_str()){return Err("La integridad de la página offline no coincide".into())}Ok(serde_json::json!({"base64":STANDARD.encode(bytes),"mime":meta["mime"],"sha256":digest}))}
#[tauri::command]
fn offline_chapter_finish(app:tauri::AppHandle,id:String,owner_id:String)->Result<(),String>{let dir=offline_dir(&app,&id)?;let mut m=read_offline_manifest(&dir)?;safe_offline_owner(&m,&owner_id)?;let total=m["pageCount"].as_u64().unwrap_or(0);let pages=m["pages"].as_array().ok_or("Manifiesto dañado")?;if pages.len()as u64!=total||pages.iter().enumerate().any(|(i,p)|p["index"].as_u64()!=Some(i as u64)){return Err("La descarga no está completa".into())}for page in pages{let index=page["index"].as_u64().unwrap_or(u64::MAX);let bytes=fs::read(dir.join(format!("page-{index}.bin"))).map_err(|_|"Falta una página descargada")?;let hash=Sha256::digest(&bytes).iter().map(|b|format!("{b:02x}")).collect::<String>();if page["sha256"].as_str()!=Some(hash.as_str()){return Err("La integridad de una página no coincide".into())}}m["status"]=serde_json::json!("complete");m["updatedAt"]=serde_json::json!(chrono_free_now());fs::write(dir.join("manifest.tmp"),serde_json::to_vec(&m).map_err(|_|"Manifiesto no válido")?).map_err(|_|"No se pudo guardar")?;fs::rename(dir.join("manifest.tmp"),dir.join("manifest.json")).map_err(|_|"No se pudo finalizar")?;Ok(())}
#[tauri::command]
fn offline_chapter_fail(app:tauri::AppHandle,id:String,owner_id:String,message:String)->Result<(),String>{let dir=offline_dir(&app,&id)?;let mut m=read_offline_manifest(&dir)?;safe_offline_owner(&m,&owner_id)?;m["status"]=serde_json::json!("failed");m["error"]=serde_json::json!(message.chars().take(240).collect::<String>());fs::write(dir.join("manifest.json"),serde_json::to_vec(&m).map_err(|_|"Manifiesto no válido")?).map_err(|_|"No se pudo guardar el estado".to_string())}
#[tauri::command]
fn offline_progress_save(app:tauri::AppHandle,id:String,owner_id:String,page:u64,completed:Option<bool>)->Result<(),String>{let dir=offline_dir(&app,&id)?;let mut m=read_offline_manifest(&dir)?;safe_offline_owner(&m,&owner_id)?;if m.get("status").and_then(Value::as_str)!=Some("complete")||page>=m["pageCount"].as_u64().unwrap_or(0){return Err("Posición offline no válida".into())}m["lastPage"]=serde_json::json!(page);m["readerCompleted"]=serde_json::json!(completed);m["pendingProgress"]=serde_json::json!(true);m["progressConflict"]=serde_json::json!(false);m["progressUpdatedAt"]=serde_json::json!(chrono_free_now());m["updatedAt"]=serde_json::json!(chrono_free_now());fs::write(dir.join("manifest.tmp"),serde_json::to_vec(&m).map_err(|_|"Manifiesto no válido")?).map_err(|_|"No se pudo guardar el progreso")?;fs::rename(dir.join("manifest.tmp"),dir.join("manifest.json")).map_err(|_|"No se pudo guardar el progreso")?;Ok(())}
#[tauri::command]
fn offline_progress_ack(app:tauri::AppHandle,id:String,owner_id:String,expected_page:Option<u64>,expected_updated_at:Option<String>)->Result<bool,String>{let dir=offline_dir(&app,&id)?;let mut m=read_offline_manifest(&dir)?;safe_offline_owner(&m,&owner_id)?;if m.get("pendingProgress").and_then(Value::as_bool)!=Some(true){return Ok(false)}if expected_page.is_some_and(|page|m.get("lastPage").and_then(Value::as_u64)!=Some(page)){return Ok(false)}if expected_updated_at.as_deref().is_some_and(|value|m.get("progressUpdatedAt").and_then(Value::as_str)!=Some(value)){return Ok(false)}m["pendingProgress"]=serde_json::json!(false);m["progressConflict"]=serde_json::json!(false);m["updatedAt"]=serde_json::json!(chrono_free_now());fs::write(dir.join("manifest.tmp"),serde_json::to_vec(&m).map_err(|_|"Manifiesto no válido")?).map_err(|_|"No se pudo actualizar el progreso")?;fs::rename(dir.join("manifest.tmp"),dir.join("manifest.json")).map_err(|_|"No se pudo actualizar el progreso")?;Ok(true)}
#[tauri::command]
fn offline_progress_conflict(app:tauri::AppHandle,id:String,owner_id:String)->Result<(),String>{offline_progress_flag(app,id,owner_id,true,true)}
fn offline_progress_flag(app:tauri::AppHandle,id:String,owner_id:String,conflict:bool,keep_pending:bool)->Result<(),String>{let dir=offline_dir(&app,&id)?;let mut m=read_offline_manifest(&dir)?;safe_offline_owner(&m,&owner_id)?;m["pendingProgress"]=serde_json::json!(keep_pending);m["progressConflict"]=serde_json::json!(conflict);m["updatedAt"]=serde_json::json!(chrono_free_now());fs::write(dir.join("manifest.tmp"),serde_json::to_vec(&m).map_err(|_|"Manifiesto no válido")?).map_err(|_|"No se pudo actualizar el progreso")?;fs::rename(dir.join("manifest.tmp"),dir.join("manifest.json")).map_err(|_|"No se pudo actualizar el progreso")?;Ok(())}
#[tauri::command]
fn offline_chapter_remove(app:tauri::AppHandle,id:String,owner_id:String)->Result<(),String>{let dir=offline_dir(&app,&id)?;if dir.exists(){let m=read_offline_manifest(&dir)?;safe_offline_owner(&m,&owner_id)?;fs::remove_dir_all(dir).map_err(|_|"No se pudo eliminar la copia offline")?}Ok(())}
#[tauri::command]
fn offline_capacity(app:tauri::AppHandle)->Result<Value,String>{fn size(p:&std::path::Path)->u64{fs::read_dir(p).ok().into_iter().flatten().flatten().map(|e|{let kind=e.file_type().ok();let path=e.path();if kind.as_ref().is_some_and(|k|k.is_dir()){size(&path)}else if kind.as_ref().is_some_and(|k|k.is_file()){e.metadata().map(|m|m.len()).unwrap_or(0)}else{0}}).sum()}let root=offline_root(&app)?;let available=fs2::available_space(&root).ok();Ok(serde_json::json!({"used":size(&root),"available":available}))}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "android")]
    {
        // Tauri Mobile initializes ndk-context before invoking the Rust entry point.
        // Android credentials are encrypted with Android Keystore by this store.
        let store = android_native_keyring_store::Store::new()
            .expect("Android secure credential store unavailable");
        keyring::set_default_store(store);
    }
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![

            discover_today,
            connect_suwayomi,
            disconnect_suwayomi,
            suwayomi_graphql,
            suwayomi_action,
            suwayomi_image,
            reader_image,
            wait_ms,
            chapter_alerts_session,
            suwayomi_chapter_pages,
            suwayomi_progress,
            suwayomi_browse,
            suwayomi_user,
            suwayomi_library_update,
            suwayomi_fetch_manga,
            suwayomi_extensions,
            offline_chapter_begin, offline_page_put, offline_chapter_get, offline_chapters_list, offline_page_get, offline_chapter_finish, offline_chapter_fail, offline_progress_save, offline_progress_ack, offline_progress_conflict, offline_chapter_remove, offline_capacity
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Ohara Reader");
}

#[cfg(test)]
mod tests {
    use super::{safe_offline_owner, valid_offline_raster};

    #[test]
    fn offline_image_signatures_reject_mismatched_mime_and_svg() {
        assert!(valid_offline_raster("image/png", b"\x89PNG\r\n\x1a\nrest"));
        assert!(valid_offline_raster("image/jpeg", &[0xff, 0xd8, 0xff, 0]));
        assert!(!valid_offline_raster("image/png", b"<svg/>"));
        assert!(!valid_offline_raster("image/svg+xml", b"<svg/>"));
    }

    #[test]
    fn offline_manifest_is_bound_to_the_owning_account() {
        let manifest = serde_json::json!({"ownerId":"account-a"});
        assert!(safe_offline_owner(&manifest, "account-a").is_ok());
        assert!(safe_offline_owner(&manifest, "account-b").is_err());
        assert!(safe_offline_owner(&manifest, "").is_err());
    }



    #[test]
    fn native_keyring_stores_and_removes_test_secret() {
        if std::env::var_os("OHARA_TEST_KEYRING").is_none() { return; }
        let entry = keyring::Entry::new("app.ohara.reader.test", "unit-test-server").unwrap();
        entry.set_password("non-production-test-value").unwrap();
        assert_eq!(entry.get_password().unwrap(), "non-production-test-value");
        entry.delete_credential().unwrap();
    }
}
