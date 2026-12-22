use ohara_suwayomi_client::{Auth, SuwayomiClient};
use std::io::{Read, Write};

#[test]
fn anonymous_connection() {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}/sub", listener.local_addr().unwrap());
    let fixture = std::thread::spawn(move || {
        for data in [
            r#"{"data":{"aboutServer":{"version":"fixture"}}}"#,
            r#"{"data":{"mangas":{"totalCount":0}}}"#,
        ] {
            let (mut socket, _) = listener.accept().unwrap();
            let mut buf = [0; 4096];
            let n = socket.read(&mut buf).unwrap();
            let request = String::from_utf8_lossy(&buf[..n]).to_ascii_lowercase();
            assert!(request.starts_with("post /sub/api/graphql "));
            assert!(!request.contains("authorization:"));
            write!(socket,"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",data.len(),data).unwrap();
        }
    });
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap()
        .block_on(async {
            let c = SuwayomiClient::new(&base, Auth::None).unwrap();
            assert_eq!(
                c.about().await.unwrap()["aboutServer"]["version"],
                "fixture"
            );
            assert_eq!(c.library(1).await.unwrap()["mangas"]["totalCount"], 0);
        });
    fixture.join().unwrap();
}

#[test]
#[ignore = "Requires explicit Suwayomi credentials"]
fn live_direct() {
    let base = std::env::var("SUWAYOMI_URL").unwrap();
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap()
        .block_on(async {
            let client = SuwayomiClient::new(&base, Auth::None).unwrap();
            let token = client
                .login(
                    &std::env::var("AUTH_USERNAME").unwrap(),
                    &std::env::var("AUTH_PASSWORD").unwrap(),
                )
                .await
                .unwrap();
            let c = SuwayomiClient::new(&base, Auth::Bearer(token.access_token)).unwrap();
            let version = c.about().await.unwrap();
            let library = c.library(3).await.unwrap();
            let sources = c.sources().await.unwrap();
            println!(
                "Version {} library {} sources {}",
                version["aboutServer"]["version"],
                library["mangas"]["totalCount"],
                sources["sources"]["totalCount"]
            );
            assert!(library["mangas"]["nodes"].is_array());
            assert!(sources["sources"]["nodes"].is_array());
        });
}
