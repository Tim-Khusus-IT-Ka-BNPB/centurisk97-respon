import SwiftUI
import Capacitor
import UIKit
import WebKit

// Capacitor opens the no-signal page for every load that ends early. One stopped because another took its place (a second
// press, a link from a chat while the first page still loads) has lost nothing, so it is kept from it: the page asked for
// last opens. All else goes on to Capacitor's own handler.
private final class LoadGuard: NSObject, WKNavigationDelegate {
    private let handler: WKNavigationDelegate

    init(_ handler: WKNavigationDelegate) {
        self.handler = handler
    }

    override func responds(to selector: Selector!) -> Bool {
        super.responds(to: selector) || handler.responds(to: selector)
    }

    override func forwardingTarget(for selector: Selector!) -> Any? {
        handler
    }

    private func replaced(_ error: Error) -> Bool {
        let error = error as NSError
        // 102 is WebKit's "frame load interrupted".
        return (error.domain == NSURLErrorDomain && error.code == NSURLErrorCancelled)
            || (error.domain == "WebKitErrorDomain" && error.code == 102)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if !replaced(error) { handler.webView?(webView, didFail: navigation, withError: error) }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if !replaced(error) { handler.webView?(webView, didFailProvisionalNavigation: navigation, withError: error) }
    }
}

// The site in a web view, marked before it draws as being in the app (app.css hides the site's own bar then).
final class SiteViewController: CAPBridgeViewController, WKScriptMessageHandler {
    var onChange: (() -> Void)?
    private var watch: NSKeyValueObservation?
    // The web view holds its delegate weakly.
    private var loads: LoadGuard?

    // Capacitor sets the web view's own script list just before this, and the first page loads after it.
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let content = webView?.configuration.userContentController else { return }
        content.addUserScript(WKUserScript(
            source: "document.documentElement.dataset.shell = 'ios';",
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))
        // The page says when it is drawn, and when the Lainnya sheet opens or closes, which changes no address.
        content.addUserScript(WKUserScript(
            source: "webkit.messageHandlers.shell.postMessage(0);"
                + "document.addEventListener('toggle', () => webkit.messageHandlers.shell.postMessage(0), true);",
            injectionTime: .atDocumentEnd,
            forMainFrameOnly: true
        ))
        content.add(self, name: "shell")
        webView?.allowsBackForwardNavigationGestures = true
        watch = webView?.observe(\.url) { [weak self] _, _ in self?.onChange?() }
        if let handler = webView?.navigationDelegate {
            loads = LoadGuard(handler)
            webView?.navigationDelegate = loads
        }
        // A respon link tapped elsewhere (a chat, a mail) while the app is open opens here.
        NotificationCenter.default.addObserver(forName: .capacitorOpenUniversalLink, object: nil, queue: .main) {
            [weak self] note in
            if let url = (note.object as? [String: Any])?["url"] as? URL { self?.open(url) }
        }
    }

    override func viewDidLoad() {
        // Capacitor starts the home here; the link that launched the app takes its place.
        super.viewDidLoad()
        if let url = ApplicationDelegateProxy.shared.lastURL { open(url) }
    }

    private func open(_ url: URL) {
        guard url.scheme == "https", url.host == "respon.bnpb.go.id" else { return }
        webView?.load(URLRequest(url: url))
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        onChange?()
    }
}

// The phone's own tab bar under the site. Its items are the site's bar, read from the page: the labels in the
// reader's language, the open page, and the theme; a tap presses the site's own link, so a page kept for no
// signal opens as it does on the site. Pages without the bar (the desk) show none.
final class ShellViewController: UIViewController, UITabBarDelegate {
    private struct Place: Decodable {
        let label: String
        let current: Bool
        let sheet: Bool
    }

    private struct Bar: Decodable {
        let places: [Place]
        let tint: [Double]
        let theme: String
    }

    private static let read = """
    (() => {
      const bar = document.querySelector('[data-site-bar]');
      if (!bar) return null;
      const places = [...bar.querySelectorAll(':scope > ul > li')].map((li) => {
        const sheet = li.querySelector('details');
        const link = li.querySelector('a');
        return {
          label: (sheet ? sheet.querySelector('summary') : link).textContent.trim(),
          current: sheet ? sheet.open : link?.getAttribute('aria-current') === 'page',
          sheet: !!sheet,
        };
      });
      // The kit's primary colour as the page draws it, for the open item.
      const probe = document.createElement('span');
      probe.className = 'text-primary';
      bar.append(probe);
      const paint = document.createElement('canvas').getContext('2d');
      paint.fillStyle = getComputedStyle(probe).color;
      probe.remove();
      paint.fillRect(0, 0, 1, 1);
      const tint = [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3);
      return JSON.stringify({ places, tint, theme: document.documentElement.dataset.theme ?? '' });
    })()
    """

    // Home, Info daerah, Lapor, Laporan saya, Lainnya: the site's own icons in SF Symbols.
    private static let symbols = ["house", "sun.max", "paperplane", "tray", "line.3.horizontal"]

    private let site = SiteViewController()
    private let bar = UITabBar()
    private var siteOnBar: NSLayoutConstraint!
    private var siteOnEdge: NSLayoutConstraint!
    private var places: [Place] = []

    override func viewDidLoad() {
        super.viewDidLoad()
        addChild(site)
        let page: UIView = site.view
        page.translatesAutoresizingMaskIntoConstraints = false
        bar.translatesAutoresizingMaskIntoConstraints = false
        bar.delegate = self
        bar.isHidden = true
        view.addSubview(page)
        view.addSubview(bar)
        site.didMove(toParent: self)
        siteOnBar = page.bottomAnchor.constraint(equalTo: bar.topAnchor)
        siteOnEdge = page.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        NSLayoutConstraint.activate([
            page.topAnchor.constraint(equalTo: view.topAnchor),
            page.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            page.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            siteOnEdge,
            bar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bar.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        site.onChange = { [weak self] in self?.readSoon() }
    }

    // The router draws the new page just after the address changes, so it reads now and once more after.
    private func readSoon() {
        for delay in [0.05, 0.5] {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                self?.site.webView?.evaluateJavaScript(Self.read) { result, _ in self?.show(result as? String) }
            }
        }
    }

    private func show(_ json: String?) {
        guard let data = json?.data(using: .utf8),
              let read = try? JSONDecoder().decode(Bar.self, from: data),
              read.places.count == Self.symbols.count
        else { return setBar(visible: false) }
        overrideUserInterfaceStyle = read.theme == "dark" ? .dark : read.theme == "light" ? .light : .unspecified
        if read.tint.count == 3 {
            bar.tintColor = UIColor(red: read.tint[0] / 255, green: read.tint[1] / 255, blue: read.tint[2] / 255, alpha: 1)
        }
        if read.places.map(\.label) != places.map(\.label) {
            bar.items = read.places.enumerated().map { index, place in
                UITabBarItem(title: place.label, image: UIImage(systemName: Self.symbols[index]), tag: index)
            }
        }
        places = read.places
        let open = places.firstIndex { $0.sheet && $0.current } ?? places.firstIndex(where: \.current)
        bar.selectedItem = open.flatMap { index in bar.items?[index] }
        setBar(visible: true)
    }

    private func setBar(visible: Bool) {
        guard bar.isHidden == visible else { return }
        bar.isHidden = !visible
        siteOnEdge.isActive = !visible
        siteOnBar.isActive = visible
    }

    func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        let press = places[item.tag].sheet
            ? "{ const d = document.querySelector('[data-site-bar] details'); d.open = !d.open; }"
            : "document.querySelectorAll('[data-site-bar] > ul > li')[\(item.tag)].querySelector('a').click();"
        site.webView?.evaluateJavaScript(press) { [weak self] _, _ in self?.readSoon() }
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> UIViewController {
        ShellViewController()
    }

    public func updateUIViewController(_ vc: UIViewController, context: Context) {}
}
