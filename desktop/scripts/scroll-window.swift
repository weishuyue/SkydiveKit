import Cocoa
final class Page: NSView {
    override var isFlipped: Bool { true }
}
let app = NSApplication.shared
app.setActivationPolicy(.regular)
var windows: [NSWindow] = []
var views: [NSScrollView] = []
func report() {
    let pointer = CGEvent(source: nil)!.location
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String:Any]] ?? []
    let front = list.first { w in
        guard let bounds = w[kCGWindowBounds as String] as? NSDictionary,
            let rect = CGRect(dictionaryRepresentation: bounds) else { return false }
        return rect.contains(pointer)
    }
    let win = windows.last!
    let state: [String:Any] = [
        "front": win.isKeyWindow && app.isActive && front?[kCGWindowNumber as String] as? Int == win.windowNumber,
        "scroll": views.map { Int($0.contentView.bounds.origin.y) }]
    var data = try! JSONSerialization.data(withJSONObject: state)
    data.append(10)
    FileHandle.standardOutput.write(data)
}
func show() {
    let screen = NSScreen.screens.first!.frame
    let win = NSWindow(contentRect: NSRect(x: screen.midX-230, y:screen.midY-170, width:460,height:340),
        styleMask:[.titled],backing:.buffered,defer:false)
    win.title = "SkydiveKit · 语音滚动测试 \(windows.count+1)"
    let scroll = NSScrollView(frame:win.contentView!.bounds)
    scroll.hasVerticalScroller = true
    let page = Page(frame:NSRect(x:0,y:0,width:405,height:3200))
    for i in 0..<80 {
        let label=NSTextField(labelWithString:"测试窗口 \(windows.count+1) · 第 \(i+1) 行")
        label.frame=NSRect(x:20,y:20+i*39,width:315,height:26)
        page.addSubview(label)
    }
    scroll.documentView=page
    win.contentView!.addSubview(scroll)
    windows.append(win)
    views.append(scroll)
    win.acceptsMouseMovedEvents=true
    win.level = .floating
    win.makeKeyAndOrderFront(nil)
    app.activate(ignoringOtherApps:true)
}
DispatchQueue.main.async { show() }
DispatchQueue.global().async {
    while let line=readLine() {
        DispatchQueue.main.async {
            if line=="next" && windows.count==1 { show() }
            else if line=="report" { report() }
        }
    }
    DispatchQueue.main.async { app.terminate(nil) }
}
DispatchQueue.main.asyncAfter(deadline:.now()+50) { app.terminate(nil) }
app.run()
