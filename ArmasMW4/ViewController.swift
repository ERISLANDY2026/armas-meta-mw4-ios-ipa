import UIKit
import WebKit

/// Armas Meta MW4: carcasa nativa mínima. Muestra a pantalla completa
/// la app web empaquetada en la carpeta «web» del bundle (lista de
/// armas meta, visor 3D WebGL y canal de actualización). Sin barra de
/// navegación: toda la interfaz vive en la web app.
class ViewController: UIViewController, WKUIDelegate {

    private var webView: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.024, green: 0.031, blue: 0.035, alpha: 1)

        let config = WKWebViewConfiguration()
        // Almacén persistente: la última versión del meta descargada
        // (localStorage) sobrevive entre aperturas.
        config.websiteDataStore = .default()
        // WebGL siempre permitido para el visor 3D.
        config.preferences.javaScriptEnabled = true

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

        guard let webDir = Bundle.main.url(forResource: "web", withExtension: nil),
              let index = Bundle.main.url(forResource: "index",
                                          withExtension: "html",
                                          subdirectory: "web") else {
            return
        }
        // Acceso de lectura a TODA la carpeta web: la página carga sus
        // JS, imágenes, iconos y modelos GLB locales desde ahí.
        webView.loadFileURL(index, allowingReadAccessTo: webDir)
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
