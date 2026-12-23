import AppKit
import UniformTypeIdentifiers
import WebKit

// The page only receives an opaque handle, a folder name and relative file names.
struct PlaybackFolder {
    let id = UUID().uuidString
    let root: URL
    let paths: Set<String>
    static let frames = #"^(first_frames/(metadata|F[0-9]{2})|time_frames/(timeline|T[0-9]{2}(_F[0-9]{2})?))\.js$"#
    static let media = #"^(videos/[^/]+\.mp4|review/all_fields(_paired|_sequential)?\.mp4|review/dic_inventory\.png|data/dic_inventory\.csv)$"#

    init(_ url: URL) {
        root = url.standardizedFileURL.resolvingSymlinksInPath()
        var files = Set<String>()
        for dir in ["first_frames", "time_frames", "videos", "review", "data"] {
            let sub = root.appendingPathComponent(dir, isDirectory: true)
            guard sub.resolvingSymlinksInPath() == sub,
                  let names = try? FileManager.default.contentsOfDirectory(atPath: sub.path) else { continue }
            for name in names {
                let path = dir + "/" + name
                if path.range(of: Self.frames, options: .regularExpression) != nil ||
                   path.range(of: Self.media, options: .regularExpression) != nil {
                    files.insert(path)
                }
            }
        }
        paths = files
    }

    func file(_ path: String, media: Bool) -> URL? {
        let url = root.appendingPathComponent(path)
        guard paths.contains(path),
              path.range(of: media ? Self.media : Self.frames, options: .regularExpression) != nil,
              url.resolvingSymlinksInPath() == url,
              let info = try? url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]),
              info.isRegularFile == true,
              media || (info.fileSize ?? Int.max) <= 48 * 1024 * 1024 else { return nil }
        return url
    }
}

@MainActor
final class App: NSObject, NSApplicationDelegate, WKScriptMessageHandlerWithReply, WKUIDelegate, WKNavigationDelegate {
    private var window: NSWindow!
    private var web: WKWebView!
    private var active: PlaybackFolder?
    private var candidate: PlaybackFolder?
    private let test = CommandLine.arguments.contains("--smoke-test")
    private let site = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)
    private var entry: URL { site.appendingPathComponent("index.html") }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "fieldplay")
        let frame = NSRect(x: 0, y: 0, width: 1320, height: 850)
        web = WKWebView(frame: frame, configuration: config)
        web.uiDelegate = self
        web.navigationDelegate = self
        window = NSWindow(contentRect: frame, styleMask: [.titled,.closable,.resizable,.miniaturizable],
                          backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.title = "FieldPlay"
        window.appearance = NSAppearance(named: .darkAqua)
        window.contentMinSize = NSSize(width: 840, height: 590)
        window.contentView = web
        if test {
            DispatchQueue.main.asyncAfter(deadline: .now()+35) { print("WebKit timeout"); exit(1) }
        } else {
            setupMenu()
            if let screen = NSScreen.main {
                let visible = screen.visibleFrame.insetBy(dx: 14, dy: 16)
                window.setFrame(window.frame.intersection(NSRect(origin: window.frame.origin, size: visible.size)), display: false)
            }
            window.center()
            window.setFrameAutosaveName("FieldPlay")
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
        }
        web.loadFileURL(entry, allowingReadAccessTo: site)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func setupMenu() {
        let bar = NSMenu()
        func menu(_ name: String) -> NSMenu {
            let item = bar.addItem(withTitle: name, action: nil, keyEquivalent: "")
            let result = NSMenu(title: name)
            item.submenu = result
            return result
        }
        let app = menu("FieldPlay")
        app.addItem(withTitle: "FieldPlay 정보", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "FieldPlay 가리기", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "FieldPlay 종료", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let file = menu("파일")
        file.addItem(withTitle: "이미지 파일 열기…", action: #selector(openImages), keyEquivalent: "o").target = self
        let chooseFolder = file.addItem(withTitle: "재생 폴더 열기…", action: #selector(openFolder), keyEquivalent: "o")
        chooseFolder.target = self
        chooseFolder.keyEquivalentModifierMask = [.command,.shift]
        file.addItem(withTitle: "표시 설정 저장…", action: #selector(save), keyEquivalent: "s").target = self
        file.addItem(withTitle: "윈도우 닫기", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        let edit = menu("편집")
        for (title, selector, key) in [("실행 취소","undo:","z"),("잘라내기","cut:","x"),
                                      ("복사","copy:","c"),("붙여넣기","paste:","v"),("전체 선택","selectAll:","a")] {
            edit.addItem(withTitle: title, action: NSSelectorFromString(selector), keyEquivalent: key)
        }
        let view = menu("보기")
        view.addItem(withTitle: "전체 화면", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
            .keyEquivalentModifierMask = [.command,.control]
        NSApp.mainMenu = bar
    }

    @objc func openImages() { web.evaluateJavaScript("document.getElementById('openImages').click()") }
    @objc func openFolder() { web.evaluateJavaScript("document.getElementById('choose').click()") }
    @objc func save() { web.evaluateJavaScript("document.getElementById('save')?.click()") }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping @MainActor (Any?,String?) -> Void) {
        guard message.frameInfo.isMainFrame, web.url?.standardizedFileURL == entry.standardizedFileURL,
              let body = message.body as? [String:String], let action = body["action"] else {
            reply(nil,"잘못된 요청입니다.")
            return
        }
        switch action {
        case "choose":
            let panel = NSOpenPanel()
            panel.canChooseDirectories = true
            panel.canChooseFiles = false
            panel.prompt = "폴더 열기"
            panel.message = "playback.html이 들어 있는 재생 폴더를 선택하세요."
            guard panel.runModal() == .OK, let url = panel.url else { reply(NSNull(),nil); return }
            let folder = PlaybackFolder(url)
            candidate = folder
            reply(["name":folder.root.lastPathComponent, "id":folder.id, "paths":Array(folder.paths)] as [String:Any],nil)
        case "accept":
            if let folder = candidate, folder.id == body["id"] {
                active = folder
                candidate = nil
            }
            reply(true,nil)
        case "read", "media":
            let folder = body["id"] == active?.id ? active : candidate
            guard let folder, folder.id == body["id"], let path = body["path"],
                  let url = folder.file(path, media: action == "media") else {
                reply(nil,"이 파일을 읽을 수 없습니다.")
                return
            }
            if action == "media" {
                reply(NSWorkspace.shared.open(url),nil)
            } else {
                Task {
                    let text = await Task.detached(priority: .userInitiated) {
                        try? String(contentsOf: url, encoding: .utf8)
                    }.value
                    reply(text, text == nil ? "파일 읽기 실패" : nil)
                }
            }
        case "save":
            guard let text = body["text"], text.utf8.count <= 65536 else { reply(nil,"설정 오류"); return }
            let panel = NSSavePanel()
            panel.allowedContentTypes = [.json]
            panel.nameFieldStringValue = body["name"] ?? "FieldPlay.json"
            guard panel.runModal() == .OK, let url = panel.url else { reply(false,nil); return }
            do {
                try text.write(to: url, atomically: true, encoding: .utf8)
                reply(true,nil)
            } catch { reply(nil,"저장하지 못했습니다.") }
        case "copy":
            NSPasteboard.general.clearContents()
            reply(NSPasteboard.general.setString(body["text"] ?? "", forType: .string),nil)
        case "fullscreen":
            window.toggleFullScreen(nil)
            reply(true,nil)
        default: reply(nil,"지원하지 않는 요청입니다.")
        }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor ([URL]?) -> Void) {
        // The image input accepts multiple files. The settings input only accepts one JSON file.
        let images = parameters.allowsMultipleSelection
        if test {
            completionHandler(images ? ["icon-512.png","icon-192.png"].map { site.appendingPathComponent($0) } : nil)
            return
        }
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = images
        panel.allowedContentTypes = images ? [.png,.jpeg,.tiff,.webP,.bmp] : [.json]
        panel.message = images ? "이미지 파일을 한 장 이상 선택하세요." : "표시 설정 파일을 선택하세요."
        completionHandler(panel.runModal() == .OK ? panel.urls : nil)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        decisionHandler(navigationAction.request.url?.standardizedFileURL == entry.standardizedFileURL ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard test else { return }
        let check = """
        const $ = id => document.getElementById(id);
        const wait = async (fn) => {
          for (let k=0; k<120; k++) {
            if (!$('problem').hidden) throw Error($('problem').textContent);
            if (fn()) return;
            await new Promise(resolve => setTimeout(resolve,60));
          }
          throw Error('Timed out at ' + JSON.stringify(document.body.dataset));
        };
        if (document.body.dataset.source!=='empty'||$('dropArea').hidden||document.querySelector('.tile'))
          throw Error('Expected an empty workspace');
        $('dropArea').click();
        await wait(()=>document.body.dataset.source==='images');
        if ($('datasetName').textContent!=='icon-192.png') throw Error('File selection failed');
        $('stepNext').click();
        await wait(()=>$('datasetName').textContent==='icon-512.png');
        $('clear').click();
        await wait(()=>document.body.dataset.source==='empty');
        $('help').click();
        $('demo').click();
        await wait(()=>document.body.dataset.source==='demo');
        document.querySelector('.tile').click();
        await wait(()=>!$('zoom').hidden);
        $('stepNext').click();
        await wait(()=>document.body.dataset.frame==='2');
        $('histOpen0').click();
        if (!$('histStats').textContent.includes('px')) throw Error('Missing histogram');
        $('closeHist').click();
        $('closeZoom').click();
        await wait(()=>!$('grid').hidden);
        return ['empty / 2 images / demo',document.body.dataset.loaded,$('frameNumber').textContent,$('afterView').width].join(' ');
        """
        webView.callAsyncJavaScript(check, arguments:[:], in:nil, in:.page) { result in
            switch result {
            case .success(let value): print("WebKit OK",value); exit(0)
            case .failure(let error): print("WebKit failed",error); exit(1)
            }
        }
    }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = App()
    app.setActivationPolicy(CommandLine.arguments.contains("--smoke-test") ? .prohibited : .regular)
    app.delegate = delegate
    withExtendedLifetime(delegate) { app.run() }
}
