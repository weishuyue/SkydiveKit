// Return a PID only after matching the disposable file URL. No other
// document's name, URL, selection or contents are returned to the test.
import Cocoa
let path = URL(fileURLWithPath: CommandLine.arguments[1]).resolvingSymlinksInPath()
let expected = CommandLine.arguments[2]
let phase = CommandLine.arguments[3]
let requiredPID = Int32(CommandLine.arguments[4])!
guard AXIsProcessTrusted(),
      let app = NSWorkspace.shared.frontmostApplication,
      app.bundleIdentifier == "com.apple.TextEdit",
      requiredPID == 0 || requiredPID == app.processIdentifier else { exit(2) }

func attribute(_ element: AXUIElement, _ name: CFString) -> CFTypeRef? {
    var result: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name, &result) == .success else { return nil }
    return result
}
func child(_ element: AXUIElement, _ name: CFString) -> AXUIElement? {
    guard let value = attribute(element, name), CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
}

let owner = AXUIElementCreateApplication(app.processIdentifier)
AXUIElementSetMessagingTimeout(owner, 0.25)
guard let window = child(owner, kAXFocusedWindowAttribute as CFString),
      let document = attribute(window, kAXDocumentAttribute as CFString) as? String,
      let url = URL(string: document), url.isFileURL,
      url.resolvingSymlinksInPath().path == path.path else { exit(3) }

guard let editor = child(owner, kAXFocusedUIElementAttribute as CFString),
      attribute(editor, kAXRoleAttribute as CFString) as? String == "AXTextArea",
      let parent = child(editor, kAXWindowAttribute as CFString), CFEqual(parent, window),
      attribute(editor, kAXValueAttribute as CFString) as? String == expected else { exit(4) }
if phase == "selected" && attribute(editor, kAXSelectedTextAttribute as CFString) as? String != expected { exit(5) }
if phase == "close" {
    guard requiredPID != 0, let close = child(window, kAXCloseButtonAttribute as CFString),
          attribute(window, "AXEdited" as CFString) as? Bool != true,
          AXUIElementPerformAction(close, kAXPressAction as CFString) == .success else { exit(6) }
    Thread.sleep(forTimeInterval: 0.3)
    if let windows = attribute(owner, kAXWindowsAttribute as CFString) as? [AXUIElement], windows.isEmpty {
        app.terminate()
    }
}
print(app.processIdentifier)
