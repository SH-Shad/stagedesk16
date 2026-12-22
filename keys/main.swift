// Presses one media key: play/pause, next or previous. It can do nothing else.
// macOS allows this only after you switch on "Stagedesk Keys" under Privacy & Security > Accessibility.
import AppKit

let codes = ["play": 16, "next": 17, "prev": 18]
let want = CommandLine.arguments.dropFirst().first ?? ""
func say(_ s: String) -> Never { print(s); fflush(stdout); exit(0) }

if want == "check" { say(CGPreflightPostEventAccess() ? "ready" : "access") }
guard let code = codes[want] else { say("unknown") }
guard CGPreflightPostEventAccess() else {
  _ = CGRequestPostEventAccess() // shows the macOS question once
  Thread.sleep(forTimeInterval: 0.4)
  say("access")
}
for down in [true, false] {
  let e = NSEvent.otherEvent(with: .systemDefined, location: .zero, modifierFlags: .init(rawValue: down ? 0xa00 : 0xb00), timestamp: 0, windowNumber: 0, context: nil,
                             subtype: 8, data1: (code << 16) | ((down ? 0xa : 0xb) << 8), data2: -1)
  guard let c = e?.cgEvent else { say("failed") }
  c.post(tap: .cghidEventTap)
  Thread.sleep(forTimeInterval: 0.03)
}
say("sent")
