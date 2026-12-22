// Stagedesk16.app: starts the desk's server, opens its window, and stops everything when you quit.
import AppKit

let port = ProcessInfo.processInfo.environment["PORT"].flatMap { Int($0) } ?? 8080
let home = FileManager.default.homeDirectoryForCurrentUser.path
let base = "http://localhost:\(port)"
let profile = ProcessInfo.processInfo.environment["STAGEDESK_PROFILE"] ?? home + "/.stagedesk-chrome"

func firstTool(_ names: [String]) -> String? { names.first { FileManager.default.isExecutableFile(atPath: $0) } }
func alert(_ title: String, _ text: String, _ buttons: [String] = ["OK"]) -> Bool {
  let a = NSAlert(); a.messageText = title; a.informativeText = text; buttons.forEach { a.addButton(withTitle: $0) }
  NSApp.activate(ignoringOtherApps: true); return a.runModal() == .alertFirstButtonReturn
}
struct Status: Decodable { let app: String; let windows: Int; let play: Bool; let rec: Bool }
func status(_ timeout: Double = 1) -> Status? {
  var r = URLRequest(url: URL(string: base + "/api/status")!); r.timeoutInterval = timeout
  let s = DispatchSemaphore(value: 0); var out: Status?
  URLSession.shared.dataTask(with: r) { d, _, _ in out = d.flatMap { try? JSONDecoder().decode(Status.self, from: $0) }; s.signal() }.resume()
  _ = s.wait(timeout: .now() + timeout + 0.5); return out
}
func arguments(_ pid: pid_t) -> String {
  var mib: [Int32] = [CTL_KERN, KERN_PROCARGS2, pid], n = 0
  guard sysctl(&mib, 3, nil, &n, nil, 0) == 0, n > 0 else { return "" }
  var b = [UInt8](repeating: 0, count: n)
  return sysctl(&mib, 3, &b, &n, nil, 0) == 0 ? String(decoding: b.prefix(n).map { $0 == 0 ? 32 : $0 }, as: UTF8.self) : ""
}
/// The separate Chrome that shows the desk. Never the Chrome you browse with.
func deskChrome() -> NSRunningApplication? {
  NSRunningApplication.runningApplications(withBundleIdentifier: "com.google.Chrome").first { arguments($0.processIdentifier).contains("--user-data-dir=" + profile + " ") }
}

final class Desk: NSObject, NSApplicationDelegate {
  var server: Process?, lifeline: Pipe?, awake: NSObjectProtocol?, quitting = false, opening = false, openedChrome = false
  var folder: URL?

  func applicationDidFinishLaunching(_ n: Notification) {
    menu()
    awake = ProcessInfo.processInfo.beginActivity(options: [.idleSystemSleepDisabled, .userInitiated], reason: "Stagedesk16 is running")
    DispatchQueue.global().async { [self] in
      if status() != nil { DispatchQueue.main.async { self.show() }; return } // already running, e.g. from the .command file
      DispatchQueue.main.async { self.start() }
    }
  }
  func findFolder() -> URL? {
    let here = Bundle.main.bundleURL.deletingLastPathComponent()
    for u in [here, UserDefaults.standard.url(forKey: "folder")].compactMap({ $0 }) where FileManager.default.isReadableFile(atPath: u.appendingPathComponent("server.js").path) {
      UserDefaults.standard.set(u, forKey: "folder"); return u
    }
    return nil
  }
  func start() {
    guard let dir = findFolder() else { _ = alert("Stagedesk16 can't find its folder", "Keep Stagedesk16.app in its own folder, next to server.js. To have it handy, drag it from there to the Dock. If macOS asked about your Desktop folder, choose Allow."); NSApp.terminate(nil); return }
    folder = dir
    guard let tool = firstTool(["/opt/homebrew/bin/node", "/usr/local/bin/node", home + "/.bun/bin/bun", "/opt/homebrew/bin/bun", "/usr/local/bin/bun"]) else {
      if alert("Stagedesk16 needs Node.js", "Install the LTS version from nodejs.org, then open Stagedesk16 again.", ["Open nodejs.org", "Quit"]) { NSWorkspace.shared.open(URL(string: "https://nodejs.org")!) }
      NSApp.terminate(nil); return
    }
    let p = Process(), pipe = Pipe()
    p.executableURL = URL(fileURLWithPath: tool); p.arguments = ["server.js"]; p.currentDirectoryURL = dir
    var env = ProcessInfo.processInfo.environment; env["STAGEDESK_APP"] = "1"; env["PORT"] = String(port); p.environment = env
    p.standardInput = pipe
    let log = dir.appendingPathComponent("data/stagedesk.log")
    try? FileManager.default.createDirectory(at: log.deletingLastPathComponent(), withIntermediateDirectories: true)
    FileManager.default.createFile(atPath: log.path, contents: nil, attributes: [.posixPermissions: 0o600])
    if let h = try? FileHandle(forWritingTo: log) { p.standardOutput = h; p.standardError = h }
    p.terminationHandler = { _ in DispatchQueue.main.async { if !self.quitting { self.server = nil; self.stopped(log) } } }
    do { try p.run() } catch { _ = alert("Stagedesk16 could not start", error.localizedDescription); NSApp.terminate(nil); return }
    server = p; lifeline = pipe
    DispatchQueue.global().async {
      for _ in 0..<50 { if status(0.5) != nil { DispatchQueue.main.async { self.show() }; return }; if !p.isRunning { return }; usleep(200_000) }
    }
  }
  func stopped(_ log: URL) {
    let text = (try? String(contentsOf: log, encoding: .utf8)) ?? ""
    let why = text.contains("is busy") ? "Another program is using port \(port). Quit it, then try again." : String(text.suffix(400))
    if alert("Stagedesk16 stopped", why, ["Start again", "Quit"]) { start() } else { NSApp.terminate(nil) }
  }
  /// Brings the desk window forward, or opens one if there is none.
  @objc func show() {
    if opening { return }; opening = true
    DispatchQueue.global().async {
      let s = status()
      DispatchQueue.main.async {
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { self.opening = false }
        guard let s else { return }
        if s.windows > 0, let c = deskChrome() { c.activate(options: [.activateAllWindows]); return }
        if s.windows > 0 { return } // open in another browser
        guard let chrome = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.google.Chrome") else { NSWorkspace.shared.open(URL(string: base)!); return }
        let c = NSWorkspace.OpenConfiguration(); c.createsNewApplicationInstance = true
        c.arguments = ["--user-data-dir=" + profile, "--app=" + base, "--autoplay-policy=no-user-gesture-required", "--no-first-run"]
        self.openedChrome = true
        NSWorkspace.shared.openApplication(at: chrome, configuration: c) { _, e in if let e { DispatchQueue.main.async { _ = alert("The window could not open", e.localizedDescription) } } }
      }
    }
  }
  func applicationShouldHandleReopen(_ s: NSApplication, hasVisibleWindows f: Bool) -> Bool { show(); return false }
  func applicationShouldTerminate(_ s: NSApplication) -> NSApplication.TerminateReply {
    if quitting { return .terminateNow }
    if let s = status(), server != nil, s.rec || s.play, !alert(s.rec ? "Stagedesk16 is recording" : "Stagedesk16 is playing", s.rec ? "Stop the recording first to keep it. Quitting now loses it." : "Quitting stops the sound.", ["Quit anyway", "Cancel"]) { return .terminateCancel }
    quitting = true
    if server != nil || openedChrome { deskChrome()?.terminate() }
    if let p = server { try? lifeline?.fileHandleForWriting.close(); p.terminate(); let end = Date().addingTimeInterval(2); while p.isRunning && Date() < end { usleep(50_000) }; if p.isRunning { kill(p.processIdentifier, SIGKILL) } }
    return .terminateNow
  }
  @objc func copyAddress() {
    let t = Process(), o = Pipe(); t.executableURL = URL(fileURLWithPath: "/usr/sbin/scutil"); t.arguments = ["--get", "LocalHostName"]; t.standardOutput = o
    try? t.run(); t.waitUntilExit()
    let name = String(decoding: o.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    NSPasteboard.general.clearContents(); NSPasteboard.general.setString("http://\(name).local:\(port)", forType: .string)
  }
  @objc func recordings() { if let f = folder ?? findFolder() { NSWorkspace.shared.open(f.appendingPathComponent("recordings")) } }
  func items() -> [NSMenuItem] {
    [("Open Desk Window", #selector(show), "o"), ("Copy iPad Address", #selector(copyAddress), ""), ("Show Recordings", #selector(recordings), "")].map { let i = NSMenuItem(title: $0.0, action: $0.1, keyEquivalent: $0.2); i.target = self; return i }
  }
  func applicationDockMenu(_ s: NSApplication) -> NSMenu? { let m = NSMenu(); items().forEach(m.addItem); return m }
  func menu() {
    let bar = NSMenu(), top = NSMenuItem(), m = NSMenu(); items().forEach(m.addItem); m.addItem(.separator())
    m.addItem(NSMenuItem(title: "Quit Stagedesk16", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")); top.submenu = m; bar.addItem(top); NSApp.mainMenu = bar
  }
}
let desk = Desk()
NSApplication.shared.delegate = desk
NSApp.setActivationPolicy(.regular)
NSApp.run()
