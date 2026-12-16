// Build with swiftc -O mac-control.swift -o skydivekit-mac
// This worker owns one session. It never takes a screenshot, uses the
// clipboard or posts global input. Its only transport is stdin/stdout.
import Cocoa
import ApplicationServices

enum Failure: String, Error {
    case permission, configuration, window, sensitive, unsupported, stale, action
}

struct Request: Decodable {
    let op: String
    let kind: String?
    let ref: String?
    let direction: String?
    let text: String?
}

struct Item {
    let identity: AnyObject
    let bounds: CGRect
    let role: String
    let label: String
    let value: String
    let invoke: (String) throws -> Void

    var kind: String { role == "field" ? "type" : "click" }
    func same(_ other: Item) -> Bool {
        CFEqual(identity, other.identity) && bounds == other.bounds && role == other.role &&
            label == other.label && value == other.value
    }
    func publicInfo(_ index: Int) -> [String: Any] {
        var info: [String: Any] = ["ref": "c\(index + 1)", "role": role, "kind": kind, "label": label]
        if role == "field" { info["filled"] = !value.isEmpty }
        if role == "checkbox" || role == "radio" { info["checked"] = value == "1" }
        return info
    }
}

struct State {
    var items: [Item] = []
    var scroll: Item?
    var y: Double { Double(scroll?.value ?? "") ?? 0 }
    func same(_ other: State) -> Bool {
        guard items.count == other.items.count, zip(items, other.items).allSatisfy({ $0.same($1) }) else { return false }
        if let a = scroll, let b = other.scroll { return a.same(b) }
        return scroll == nil && other.scroll == nil
    }
    var view: [String: Any] {
        ["controls": items.enumerated().map { $0.element.publicInfo($0.offset) },
         "up": scroll != nil && y > 0, "down": scroll != nil && y < 1, "y": y]
    }
    func apply(_ request: Request) throws {
        if request.kind == "scroll" {
            guard let bar = scroll, let direction = request.direction, ["up", "down"].contains(direction) else {
                throw Failure.unsupported
            }
            let position = max(0, min(1, y + (direction == "down" ? 0.25 : -0.25)))
            guard position != y else { throw Failure.stale }
            try bar.invoke(String(position))
            return
        }
        guard let index = items.indices.first(where: { "c\($0 + 1)" == request.ref }),
              items[index].kind == request.kind else { throw Failure.stale }
        let target = items[index]
        if target.kind == "type" {
            guard let text = request.text, !text.isEmpty, text.utf16.count <= 160,
                  !text.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }) else {
                throw Failure.unsupported
            }
            try target.invoke(text)
        } else {
            try target.invoke("")
        }
    }
}

func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else { return nil }
    return value
}

func writable(_ el: AXUIElement) -> Bool {
    var result = DarwinBoolean(false)
    return AXUIElementIsAttributeSettable(el, kAXValueAttribute as CFString, &result) == .success && result.boolValue
}

func bounds(_ el: AXUIElement) -> CGRect? {
    guard let point = attribute(el, kAXPositionAttribute), let extent = attribute(el, kAXSizeAttribute),
          CFGetTypeID(point) == AXValueGetTypeID(), CFGetTypeID(extent) == AXValueGetTypeID() else { return nil }
    var p = CGPoint.zero
    var s = CGSize.zero
    guard AXValueGetValue(point as! AXValue, .cgPoint, &p), AXValueGetValue(extent as! AXValue, .cgSize, &s),
          p.x.isFinite, p.y.isFinite, s.width.isFinite, s.height.isFinite, s.width > 0, s.height > 0 else { return nil }
    return CGRect(origin: p, size: s)
}

func nameOf(_ el: AXUIElement) -> String? {
    for key in [kAXTitleAttribute, kAXDescriptionAttribute, kAXPlaceholderValueAttribute] {
        if let raw = attribute(el, key) as? String {
            let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if !text.isEmpty && text.utf16.count <= 90 && text.rangeOfCharacter(from: .controlCharacters) == nil {
                return text
            }
        }
    }
    return nil
}

final class WindowSource {
    let app: NSRunningApplication
    let root: AXUIElement
    let title: String
    let system = AXUIElementCreateSystemWide()
    var pinned: AXUIElement?

    init() throws {
        guard AXIsProcessTrusted() else { throw Failure.permission }
        let env = ProcessInfo.processInfo.environment
        guard let bundle = env["SKYDIVEKIT_MAC_BUNDLE"], !bundle.isEmpty,
              let title = env["SKYDIVEKIT_MAC_TITLE"], !title.isEmpty else { throw Failure.configuration }
        let apps = NSRunningApplication.runningApplications(withBundleIdentifier: bundle)
        guard apps.count == 1, let app = apps.first else { throw Failure.window }
        self.app = app
        self.title = title
        root = AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(root, 0.35)
        AXUIElementSetMessagingTimeout(system, 0.35)
    }

    func window() throws -> AXUIElement {
        guard !app.isTerminated, !app.isHidden,
              let list = attribute(root, kAXWindowsAttribute) as? [AXUIElement] else { throw Failure.window }
        let matches = list.filter { attribute($0, kAXTitleAttribute) as? String == title }
        guard matches.count == 1, let win = matches.first,
              attribute(win, kAXSubroleAttribute) as? String == kAXStandardWindowSubrole,
              attribute(win, kAXMinimizedAttribute) as? Bool == false,
              bounds(win) != nil else { throw Failure.window }
        if let prior = pinned, !CFEqual(prior, win) { throw Failure.window }
        pinned = win
        return win
    }

    // AppKit returns the page button or thumb under the pointer for a
    // standard scrollbar. Never dispatch an action to the hit child.
    func hitsTarget(_ hit: AXUIElement, _ el: AXUIElement, _ win: AXUIElement, _ role: String) -> Bool {
        if CFEqual(hit, el) { return true }
        var pid: pid_t = 0
        guard role == kAXScrollBarRole,
              AXUIElementGetPid(hit, &pid) == .success, pid == app.processIdentifier,
              let owner = attribute(hit, kAXWindowAttribute), CFEqual(owner, win),
              let parent = attribute(hit, kAXParentAttribute), CFEqual(parent, el),
              let childRole = attribute(hit, kAXRoleAttribute) as? String else { return false }
        if childRole == kAXValueIndicatorRole { return true }
        guard childRole == kAXButtonRole,
              let subrole = attribute(hit, kAXSubroleAttribute) as? String else { return false }
        return subrole == kAXIncrementPageSubrole || subrole == kAXDecrementPageSubrole
    }

    func requireHit(_ el: AXUIElement, _ rect: CGRect, _ win: AXUIElement, _ role: String, _ name: String? = nil) throws {
        var hit: AXUIElement?
        var pid: pid_t = 0
        guard AXIsProcessTrusted(), CFEqual(try window(), win),
              bounds(el) == rect, attribute(el, kAXRoleAttribute) as? String == role,
              attribute(el, kAXEnabledAttribute) as? Bool == true,
              name == nil || nameOf(el) == name,
              AXUIElementGetPid(el, &pid) == .success, pid == app.processIdentifier,
              AXUIElementCopyElementAtPosition(system, Float(rect.midX), Float(rect.midY), &hit) == .success,
              let item = hit, hitsTarget(item, el, win, role),
              let owner = attribute(el, kAXWindowAttribute), CFEqual(owner, win) else { throw Failure.stale }
    }

    func observe() throws -> State {
        guard AXIsProcessTrusted() else { throw Failure.permission }
        let win = try window()
        guard let frame = bounds(win) else { throw Failure.window }
        var result = State()
        var bars = [Item]()
        var queue = [win]
        var index = 0
        let deadline = ProcessInfo.processInfo.systemUptime + 3
        while index < queue.count {
            guard ProcessInfo.processInfo.systemUptime < deadline else { throw Failure.unsupported }
            let el = queue[index]
            index += 1
            guard let role = attribute(el, kAXRoleAttribute) as? String else { throw Failure.stale }
            let subrole = attribute(el, kAXSubroleAttribute) as? String ?? ""
            if subrole == kAXSecureTextFieldSubrole { throw Failure.sensitive }
            if role == kAXSheetRole || role == kAXDrawerRole { throw Failure.unsupported }
            if [kAXWindowRole, kAXGroupRole, kAXSplitGroupRole, kAXToolbarRole, kAXScrollAreaRole,
                kAXTabGroupRole, kAXRadioGroupRole, kAXListRole].contains(role) {
                let children = (attribute(el, kAXChildrenAttribute) as? [AXUIElement]) ?? []
                guard queue.count + children.count <= 220 else { throw Failure.unsupported }
                queue.append(contentsOf: children)
                continue
            }
            guard attribute(el, kAXEnabledAttribute) as? Bool == true,
                  let rect = bounds(el), frame.contains(rect) else { continue }
            if role == kAXScrollBarRole {
                guard attribute(el, kAXOrientationAttribute) as? String == kAXVerticalOrientationValue,
                      writable(el), let v = attribute(el, kAXValueAttribute) as? Double, (0...1).contains(v) else { continue }
                bars.append(Item(identity: el, bounds: rect, role: "scroll", label: "", value: String(v)) { [unowned self] raw in
                    try self.requireHit(el, rect, win, role)
                    guard attribute(el, kAXValueAttribute) as? Double == v, let n = Double(raw), AXUIElementSetAttributeValue(el, kAXValueAttribute as CFString,
                      NSNumber(value: n)) == .success else { throw Failure.action }
                })
                continue
            }
            let names = [kAXButtonRole: "button", kAXCheckBoxRole: "checkbox",
                         kAXRadioButtonRole: "radio", kAXTextFieldRole: "field"]
            guard let kind = names[role], let name = nameOf(el),
                  ![kAXCloseButtonSubrole, kAXMinimizeButtonSubrole, kAXZoomButtonSubrole, kAXFullScreenButtonSubrole].contains(subrole)
                  else { continue }
            if kind == "field" {
                guard writable(el), let prior = attribute(el, kAXValueAttribute) as? String else { continue }
                result.items.append(Item(identity: el, bounds: rect, role: kind, label: name, value: prior) { [unowned self] text in
                    try self.requireHit(el, rect, win, role, name)
                    guard attribute(el, kAXSubroleAttribute) as? String != kAXSecureTextFieldSubrole,
                          attribute(el, kAXValueAttribute) as? String == prior,
                          AXUIElementSetAttributeValue(el, kAXValueAttribute as CFString, text as CFString) == .success,
                          attribute(el, kAXValueAttribute) as? String == text else { throw Failure.action }
                })
            } else {
                var actions: CFArray?
                guard AXUIElementCopyActionNames(el, &actions) == .success,
                      (actions as? [String])?.contains(kAXPressAction) == true else { continue }
                let value = (attribute(el, kAXValueAttribute) as? NSNumber)?.stringValue ?? ""
                result.items.append(Item(identity: el, bounds: rect, role: kind, label: name, value: value) { [unowned self] _ in
                    try self.requireHit(el, rect, win, role, name)
                    guard ((attribute(el, kAXValueAttribute) as? NSNumber)?.stringValue ?? "") == value,
                          AXUIElementPerformAction(el, kAXPressAction as CFString) == .success else { throw Failure.action }
                })
            }
            guard result.items.count <= 48 else { throw Failure.unsupported }
        }
        if bars.count == 1 { result.scroll = bars[0] }
        guard !result.items.isEmpty || result.scroll != nil else { throw Failure.unsupported }
        guard bounds(win) == frame else { throw Failure.stale }
        return result
    }
}

// No system permissions or foreground input are used by the demo. These
// controls belong to this process and aren't attached to a user's window.
final class Demo: NSObject {
    let expand = NSButton(title: "展开设置", target: nil, action: nil)
    let field = NSTextField(frame: NSRect(x: 12, y: 40, width: 240, height: 24))
    let toggle = NSButton(checkboxWithTitle: "显示预览", target: nil, action: nil)
    let scroll = NSScrollView(frame: NSRect(x: 0, y: 0, width: 320, height: 200))
    override init() {
        super.init()
        field.placeholderString = "标签名称"
        expand.target = self
        expand.action = #selector(reveal)
        scroll.documentView = NSView(frame: NSRect(x: 0, y: 0, width: 320, height: 1000))
        scroll.contentView.scroll(to: .zero)
    }
    var window: NSWindow?
    func present() {
        let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 340, height: 260),
                           styleMask: [.titled, .closable], backing: .buffered, defer: false)
        window = win
        win.title = "SkydiveKit · 试用窗口"
        win.isReleasedWhenClosed = false
        let content = win.contentView!
        let note = NSTextField(labelWithString: "在 DSH 侧栏确认操作，观察这里的变化")
        note.frame = NSRect(x: 18, y: 215, width: 310, height: 24)
        content.addSubview(note)
        expand.frame = NSRect(x: 12, y: 164, width: 125, height: 36)
        field.frame = NSRect(x: 18, y: 170, width: 176, height: 24)
        toggle.frame = NSRect(x: 208, y: 170, width: 116, height: 24)
        field.isHidden = true
        toggle.isHidden = true
        scroll.frame = NSRect(x: 18, y: 18, width: 304, height: 134)
        scroll.hasVerticalScroller = true
        scroll.scrollerStyle = .legacy
        let doc = NSView(frame: NSRect(x: 0, y: 0, width: 275, height: 1134))
        for i in 0..<40 {
            let line = NSTextField(labelWithString: "试用项目  \(i + 1)")
            line.frame = NSRect(x: 10, y: 1100 - 28 * i, width: 240, height: 24)
            doc.addSubview(line)
        }
        scroll.documentView = doc
        scroll.contentView.scroll(to: NSPoint(x: 0, y: 1000))
        for view in [expand, field, toggle, scroll] as [NSView] { content.addSubview(view) }
        win.center()
        win.level = .floating
        win.orderFrontRegardless()
        _ = NotificationCenter.default.addObserver(forName: NSWindow.willCloseNotification,
            object: win, queue: .main) { _ in NSApp.terminate(nil) }
    }
    @objc func reveal() {
        expand.isHidden = true
        field.isHidden = false
        toggle.isHidden = false
    }
    func observe() throws -> State {
        var state = State()
        if !expand.isHidden {
            state.items.append(Item(identity: expand, bounds: expand.frame, role: "button", label: expand.title, value: "") { [unowned self] _ in
                self.expand.performClick(nil)
            })
        } else {
            state.items.append(Item(identity: field, bounds: field.frame, role: "field",
                label: field.placeholderString!, value: field.stringValue) { [unowned self] text in
                self.field.stringValue = text
                guard self.field.stringValue == text else { throw Failure.action }
            })
            state.items.append(Item(identity: toggle, bounds: toggle.frame, role: "checkbox",
                label: toggle.title, value: toggle.state == .on ? "1" : "0") { [unowned self] _ in
                self.toggle.performClick(nil)
            })
        }
        let maxY = scroll.documentView!.frame.height - scroll.contentView.bounds.height
        let offset = scroll.contentView.bounds.origin.y
        let y = (window == nil ? offset : maxY - offset) / maxY
        state.scroll = Item(identity: scroll, bounds: scroll.frame, role: "scroll", label: "",
            value: String(Double(y))) { [unowned self] raw in
            let fraction = CGFloat(Double(raw)!)
            self.scroll.contentView.scroll(to: CGPoint(x: 0, y: maxY * (self.window == nil ? fraction : 1 - fraction)))
            self.scroll.reflectScrolledClipView(self.scroll.contentView)
        }
        return state
    }
}

final class Session {
    let read: () throws -> State
    var prior: State?
    var revision = 0
    init(_ source: @escaping () throws -> State) { read = source }
    func handle(_ req: Request) throws -> [String: Any] {
        let state = try read()
        if req.op == "snapshot" {
            if (prior ?? baseline)?.same(state) != true { revision += 1 }
            baseline = nil
            prior = state
            return ["view": state.view, "revision": revision]
        }
        guard let previous = prior, previous.same(state) else { throw Failure.stale }
        if req.op == "verify" { return ["ok": true] }
        guard req.op == "perform" else { throw Failure.unsupported }
        prior = nil
        try state.apply(req)
        // Compare the next observation with the approved state. Retain it
        // solely for comparison, never as a reusable action capability.
        baseline = previous
        return ["ok": true]
    }
    var baseline: State?
}

func reply(_ data: [String: Any]) {
    if var bytes = try? JSONSerialization.data(withJSONObject: data) {
        bytes.append(10)
        FileHandle.standardOutput.write(bytes)
    }
}

func process(_ line: String, _ session: Session) {
    autoreleasepool {
        do {
            guard line.utf8.count <= 4096 else { throw Failure.configuration }
            let req = try JSONDecoder().decode(Request.self, from: Data(line.utf8))
            reply(try session.handle(req))
        } catch {
            session.prior = nil
            reply(["error": (error as? Failure ?? .unsupported).rawValue])
        }
    }
}

if CommandLine.arguments.count == 2 && CommandLine.arguments[1] == "--check" {
    reply(["accessibility": AXIsProcessTrusted()])
    exit(0)
}

do {
    let session: Session
    switch Array(CommandLine.arguments.dropFirst()) {
    case ["--demo"]:
        _ = NSApplication.shared
        session = Session(Demo().observe)
    case ["--trial"]:
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        let demo = Demo()
        demo.present()
        session = Session(demo.observe)
        DispatchQueue.global().async {
            while let line = readLine() {
                DispatchQueue.main.sync { process(line, session) }
            }
            DispatchQueue.main.async { app.terminate(nil) }
        }
        app.run()
        exit(0)
    case ["--window"]:
        session = Session(try WindowSource().observe)
    default: throw Failure.configuration
    }
    while let line = readLine() { process(line, session) }
} catch {
    reply(["error": (error as? Failure ?? .configuration).rawValue])
}
