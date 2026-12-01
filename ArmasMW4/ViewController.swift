import UIKit
import WebKit

/// Armas Meta MW4: carcasa nativa mínima. Muestra a pantalla completa
/// la app web empaquetada en la carpeta «web» del bundle (lista de
/// armas meta, visor 3D WebGL y canal de actualización). Sin barra de
/// navegación: toda la interfaz vive en la web app.
///
/// v1.1 — La carpeta web ya NO se carga con `loadFileURL`: sobre
/// `file://`, WKWebView bloquea las peticiones XHR/fetch del
/// GLTFLoader y el modelo 3D nunca llegaba (la página y las imágenes
/// sí se veían; el .glb no). Ahora la web se sirve por un esquema
/// propio (`mw4app://`) con un `WKURLSchemeHandler` que responde
/// desde el bundle — el mismo patrón probado en Jared's Scrolling
/// con su esquema «jsstream». Para la capa web es equivalente a
/// HTTP: las rutas relativas (img/, icons/, models/, js/) funcionan
/// igual y el XHR del .glb pasa por el handler.
class ViewController: UIViewController, WKUIDelegate {

    private var webView: WKWebView!
    private var webHandler: LocalWebSchemeHandler!

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.024, green: 0.031, blue: 0.035, alpha: 1)

        guard let webDir = Bundle.main.url(forResource: "web", withExtension: nil) else {
            return
        }
        webHandler = LocalWebSchemeHandler(root: webDir)

        let config = WKWebViewConfiguration()
        // Almacén persistente: la última versión del meta descargada
        // (localStorage) sobrevive entre aperturas.
        config.websiteDataStore = .default()
        // WebGL siempre permitido para el visor 3D.
        config.preferences.javaScriptEnabled = true
        // La carpeta web local se sirve por el esquema propio.
        config.setURLSchemeHandler(webHandler, forURLScheme: LocalWebSchemeHandler.scheme)

        webView = WKWebView(frame: .zero, configuration: config)
        webView.uiDelegate = self
        webView.backgroundColor = view.backgroundColor
        webView.isOpaque = false
        webView.scrollView.bounces = false
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)

        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])

        let indexURL = URL(string: "\(LocalWebSchemeHandler.scheme)://app/index.html")!
        webView.load(URLRequest(url: indexURL))
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    // MARK: - WKUIDelegate (avisos JS como alertas nativas)

    func webView(_ webView: WKWebView,
                 runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping () -> Void) {
        guard presentedViewController == nil else { completionHandler(); return }
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }
}

/// Sirve la carpeta «web» del bundle bajo el esquema `mw4app://app/…`.
///
/// Cada petición se resuelve a un archivo local (la ruta de la URL
/// contra la raíz de la carpeta web, sin permitir salir de ella) y se
/// responde de forma síncrona con su MIME correcto — en particular
/// `model/gltf-binary` para los .glb, que es lo que el GLTFLoader
/// necesita para cargar por XHR. Las respuestas síncronas son el
/// patrón seguro aquí: archivos locales pequeños (el mayor, ~600 KB)
/// y sin trabajo en curso que `stop` deba cancelar.
final class LocalWebSchemeHandler: NSObject, WKURLSchemeHandler {

    static let scheme = "mw4app"

    private let root: URL

    init(root: URL) {
        self.root = root.standardizedFileURL
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(LocalWebSchemeHandler.error(400, "URL inválida"))
            return
        }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }

        // La ruta siempre dentro de la carpeta web del bundle.
        let fileURL = root.appendingPathComponent(String(path.drop(while: { $0 == "/" })))
            .standardizedFileURL
        guard fileURL.path.hasPrefix(root.path) else {
            LocalWebSchemeHandler.respond(urlSchemeTask, url: url, status: 403, body: "Prohibido")
            return
        }
        guard let data = try? Data(contentsOf: fileURL), !data.isEmpty || FileManager.default.fileExists(atPath: fileURL.path) else {
            LocalWebSchemeHandler.respond(urlSchemeTask, url: url, status: 404, body: "No encontrado")
            return
        }
        let headers = [
            "Content-Type": LocalWebSchemeHandler.mimeType(for: fileURL.pathExtension),
            "Content-Length": String(data.count),
            "Cache-Control": "no-cache",
        ]
        guard let response = HTTPURLResponse(url: url, statusCode: 200,
                                             httpVersion: "HTTP/1.1", headerFields: headers) else {
            urlSchemeTask.didFailWithError(LocalWebSchemeHandler.error(500, "Respuesta inválida"))
            return
        }
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        // Respuestas síncronas: cuando `stop` llega, la petición ya
        // terminó en `start`; no hay trabajo que cancelar.
    }

    // MARK: - Utilidades

    private static func respond(_ task: WKURLSchemeTask, url: URL, status: Int, body: String) {
        let data = Data(body.utf8)
        let headers = ["Content-Type": "text/plain; charset=utf-8",
                       "Content-Length": String(data.count)]
        if let response = HTTPURLResponse(url: url, statusCode: status,
                                          httpVersion: "HTTP/1.1", headerFields: headers) {
            task.didReceive(response)
            task.didReceive(data)
            task.didFinish()
        } else {
            task.didFailWithError(error(status, body))
        }
    }

    private static func error(_ code: Int, _ message: String) -> NSError {
        NSError(domain: "LocalWebSchemeHandler", code: code,
                userInfo: [NSLocalizedDescriptionKey: message])
    }

    private static func mimeType(for ext: String) -> String {
        switch ext.lowercased() {
        case "html", "htm": return "text/html; charset=utf-8"
        case "js": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "gif": return "image/gif"
        case "svg": return "image/svg+xml"
        case "ico": return "image/x-icon"
        case "glb": return "model/gltf-binary"
        case "gltf": return "model/gltf+json"
        case "bin": return "application/octet-stream"
        case "woff": return "font/woff"
        case "woff2": return "font/woff2"
        default: return "application/octet-stream"
        }
    }
}
