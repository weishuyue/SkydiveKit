// Independent AppKit target. stdin can request state or cover the
// window for a negative test, but can never drive the controls.
import Cocoa

final class Document: NSView {
    override var isFlipped: Bool { true }
}

final class Fixture: NSObject {
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 340, height: 225),
                          styleMask: [.titled], backing: .buffered, defer: false)
    let field = NSTextField(frame: NSRect(x: 18, y: 142, width: 168, height: 24))
    let check = NSButton(checkboxWithTitle: "显示预览", target: nil, action: nil)
    let scroll = NSScrollView(frame: NSRect(x: 18, y: 16, width: 304, height: 110))
    var expanded = false
    var cover: NSWindow?

    func coverControls() {
        let blocker = NSWindow(contentRect: window.frame, styleMask: [.titled],
                               backing: .buffered, defer: false)
        blocker.title = "SkydiveKit · 遮挡测试"
        blocker.level = .floating
        blocker.orderFrontRegardless()
        cover = blocker
    }

    func show() {
        let content = window.contentView!
        let note = NSTextField(labelWithString: "SkydiveKit 自动测试中 · 即将自动关闭")
        note.frame = NSRect(x: 18, y: 184, width: 308, height: 22)
        content.addSubview(note)
        let button = NSButton(title: "展开设置", target: self, action: #selector(expand(_:)))
        button.frame = NSRect(x: 14, y: 136, width: 130, height: 34)
        content.addSubview(button)
        field.placeholderString = "标签名称"
        field.setAccessibilityLabel("标签名称")
        check.frame = NSRect(x: 200, y: 142, width: 110, height: 24)
        field.isHidden = true
        check.isHidden = true
        content.addSubview(field)
        content.addSubview(check)
        scroll.hasVerticalScroller = true
        scroll.scrollerStyle = .legacy
        scroll.autohidesScrollers = false
        let document = Document(frame: NSRect(x: 0, y: 0, width: 250, height: 1110))
        for i in 0..<40 {
            let row = NSTextField(labelWithString: "测试行 \(i + 1)")
            row.frame = NSRect(x: 8, y: 6 + 27 * i, width: 220, height: 22)
            document.addSubview(row)
        }
        scroll.documentView = document
        content.addSubview(scroll)
        window.title = CommandLine.arguments[1]
        let frame = NSScreen.main!.visibleFrame
        window.setFrameTopLeftPoint(NSPoint(x: frame.maxX - 370, y: frame.maxY - 48))
        window.level = .floating
        window.orderFrontRegardless()
    }

    @objc func expand(_ sender: NSButton) {
        expanded = true
        sender.isHidden = true
        field.isHidden = false
        check.isHidden = false
    }

    func report() {
        let clip = scroll.contentView.bounds
        let ratio = clip.minY / (scroll.documentView!.bounds.height - clip.height)
        let state: [String: Any] = ["expanded": expanded, "matches": field.stringValue == CommandLine.arguments[2],
                                     "checked": check.state == .on, "percent": Int((100 * ratio).rounded())]
        var data = try! JSONSerialization.data(withJSONObject: state)
        data.append(10)
        FileHandle.standardOutput.write(data)
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let fixture = Fixture()
fixture.show()
DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { fixture.report() }
DispatchQueue.main.asyncAfter(deadline: .now() + 260) { app.terminate(nil) }
DispatchQueue.global().async {
    while let line = readLine() {
        if line == "state" { DispatchQueue.main.async { fixture.report() } }
        if line == "cover" {
            DispatchQueue.main.async {
                fixture.coverControls()
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { fixture.report() }
            }
        }
    }
    DispatchQueue.main.async { app.terminate(nil) }
}
app.run()
