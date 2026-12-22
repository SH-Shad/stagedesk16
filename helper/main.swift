// Stagedesk Audio: takes the sound of other Mac apps (Spotify, a browser, ...) and sends it to the Stagedesk server on this Mac.
// While it runs, those apps are silent on their own and are heard only through the desk. When it quits they sound normal again.
//   --list [--exclude-pid N]                               print apps that can be captured, as JSON
//   --run --port P --target KEY|all [--exclude-pid N]...   capture
//   --run --port P --tone                                  send a test tone instead (needs no permission)
import Foundation
import CoreAudio
import AppKit

// ---------- arguments ----------
var port = 8080, target = "all", tone = false, list = false, excluded: [pid_t] = []
var it = CommandLine.arguments.dropFirst().makeIterator()
while let a = it.next() {
  switch a {
  case "--list": list = true
  case "--tone": tone = true
  case "--port": port = Int(it.next() ?? "") ?? port
  case "--target": target = it.next() ?? target
  case "--exclude-pid": if let p = pid_t(it.next() ?? "") { excluded.append(p) }
  default: break
  }
}

// ---------- processes ----------
func parent(_ pid: pid_t) -> pid_t {
  var info = kinfo_proc(), size = MemoryLayout<kinfo_proc>.stride
  var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, pid]
  return sysctl(&mib, 4, &info, &size, nil, 0) == 0 && size > 0 ? info.kp_eproc.e_ppid : 0
}
func path(_ pid: pid_t) -> String {
  var buf = [CChar](repeating: 0, count: 4096)
  return proc_pidpath(pid, &buf, 4096) > 0 ? String(cString: buf) : ""
}
func appPath(_ p: String) -> String? { // the outermost .app around an executable
  guard let r = p.range(of: ".app/") else { return nil }
  return String(p[..<r.lowerBound]) + ".app"
}
typealias RespFn = @convention(c) (pid_t) -> pid_t
let responsible: RespFn? = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "responsibility_get_pid_responsible_for_pid").map { unsafeBitCast($0, to: RespFn.self) }
/// The main process of the app a helper process belongs to. Two copies of Chrome give two different answers.
func mainPid(_ pid: pid_t) -> pid_t {
  var p = pid
  guard let app = appPath(path(p)) else { // e.g. Safari plays sound from a shared system process
    if let r = responsible?(pid), r > 0, r != pid, appPath(path(r)) != nil { return r }
    return pid
  }
  while true { let up = parent(p); if up > 1, appPath(path(up)) == app { p = up } else { return p } }
}
func arguments(_ pid: pid_t) -> String {
  var mib: [Int32] = [CTL_KERN, KERN_PROCARGS2, pid], size = 0
  guard sysctl(&mib, 3, nil, &size, nil, 0) == 0, size > 0 else { return "" }
  var buf = [UInt8](repeating: 0, count: size)
  guard sysctl(&mib, 3, &buf, &size, nil, 0) == 0 else { return "" }
  return String(decoding: buf.prefix(size).map { $0 == 0 ? 32 : $0 }, as: UTF8.self)
}

// ---------- Core Audio ----------
func addr(_ s: AudioObjectPropertySelector) -> AudioObjectPropertyAddress { .init(mSelector: s, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain) }
func value<T>(_ id: AudioObjectID, _ s: AudioObjectPropertySelector, _ d: T) -> T {
  var a = addr(s), v = d, n = UInt32(MemoryLayout<T>.size)
  return withUnsafeMutablePointer(to: &v) { AudioObjectGetPropertyData(id, &a, 0, nil, &n, $0) } == noErr ? v : d
}
struct Proc { let id: AudioObjectID, main: pid_t, key: String, name: String, playing: Bool }
func audioProcs() -> [Proc] {
  let sys = AudioObjectID(kAudioObjectSystemObject)
  var a = addr(kAudioHardwarePropertyProcessObjectList), n: UInt32 = 0
  guard AudioObjectGetPropertyDataSize(sys, &a, 0, nil, &n) == noErr, n > 0 else { return [] }
  var ids = [AudioObjectID](repeating: 0, count: Int(n) / 4)
  guard AudioObjectGetPropertyData(sys, &a, 0, nil, &n, &ids) == noErr else { return [] }
  let me = getpid(), skip = Set(excluded.map(mainPid))
  return ids.prefix(Int(n) / 4).compactMap { id in
    let pid: pid_t = value(id, kAudioProcessPropertyPID, 0)
    guard pid > 0, pid != me else { return nil }
    let m = mainPid(pid)
    // Never capture the desk itself: that would feed its output back into its input.
    if skip.contains(m) || arguments(m).contains(".stagedesk-chrome") { return nil }
    guard let app = appPath(path(m)), !app.hasSuffix("/Stagedesk Audio.app") else { return nil }
    let run = NSRunningApplication(processIdentifier: m)
    let key = run?.bundleIdentifier ?? Bundle(path: app)?.bundleIdentifier ?? app
    let name = run?.localizedName ?? ((app as NSString).lastPathComponent as NSString).deletingPathExtension
    return Proc(id: id, main: m, key: key, name: name, playing: value(id, kAudioProcessPropertyIsRunningOutput, UInt32(0)) != 0)
  }
}

if list {
  var seen: [String: (String, Bool)] = [:]
  for p in audioProcs() where !p.key.hasPrefix("com.apple.") || ["com.apple.Safari", "com.apple.Music", "com.apple.podcasts", "com.apple.TV", "com.apple.QuickTimePlayerX", "com.apple.VLC"].contains(p.key) {
    seen[p.key] = (p.name, (seen[p.key]?.1 ?? false) || p.playing)
  }
  let out = seen.map { ["key": $0.key, "name": $0.value.0, "playing": $0.value.1] as [String: Any] }
  FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject: out))
  exit(0)
}

// ---------- link to the server ----------
let session = URLSession(configuration: .ephemeral)
let ws = session.webSocketTask(with: URL(string: "ws://127.0.0.1:\(port)/pcm?role=mac")!)
let q = DispatchQueue(label: "stagedesk.audio", qos: .userInteractive)
// Sound arrives on its own queue. Stopping the device waits for that queue, so it must never be the one doing the stopping.
let ioq = DispatchQueue(label: "stagedesk.io", qos: .userInteractive)
var pending = 0
func quit() -> Never {
  // Whatever happens, be gone within a second: the captured apps stay silent for as long as this runs.
  DispatchQueue.global().asyncAfter(deadline: .now() + 1) { _exit(0) }
  teardown(); exit(0)
}
func listen() { ws.receive { r in if case .failure = r { q.async { quit() } } else { listen() } } } // server or desk gone: quit, so apps are heard again
func status(_ s: String) { ws.send(.string("{\"state\":\"\(s)\"}")) { _ in } }
var out = [Int16]()
func push(rate: Double) {
  while out.count >= 960 {
    var d = Data([1, 2, 0, 0]); var r = UInt32(rate).littleEndian
    withUnsafeBytes(of: &r) { d.append(contentsOf: $0) }
    out.prefix(960).withUnsafeBytes { d.append(contentsOf: $0) }
    out.removeFirst(960)
    if pending > 40 { continue } // the desk is not keeping up: drop, don't pile up delay
    pending += 1
    ws.send(.data(d)) { _ in q.async { pending -= 1 } }
  }
}

// ---------- capture ----------
var tap = AudioObjectID(kAudioObjectUnknown), agg = AudioObjectID(kAudioObjectUnknown), proc: AudioDeviceIOProcID?, current: Set<AudioObjectID> = []
var heard = false
func teardown() {
  if agg != kAudioObjectUnknown { if let p = proc { AudioDeviceStop(agg, p); AudioDeviceDestroyIOProcID(agg, p) }; AudioHardwareDestroyAggregateDevice(agg) }
  if tap != kAudioObjectUnknown { AudioHardwareDestroyProcessTap(tap) }
  agg = AudioObjectID(kAudioObjectUnknown); tap = agg; proc = nil; current = []
}
func build(_ ids: Set<AudioObjectID>) {
  teardown()
  guard !ids.isEmpty else { status("waiting"); return }
  let d = CATapDescription(stereoMixdownOfProcesses: Array(ids))
  d.uuid = UUID(); d.name = "Stagedesk"; d.isPrivate = true; d.muteBehavior = .mutedWhenTapped
  var e = AudioHardwareCreateProcessTap(d, &tap)
  guard e == noErr else { status("error \(e)"); teardown(); return }
  let f: AudioStreamBasicDescription = value(tap, kAudioTapPropertyFormat, AudioStreamBasicDescription())
  let rate = f.mSampleRate > 0 ? f.mSampleRate : 48000
  let desc: [String: Any] = [
    kAudioAggregateDeviceNameKey: "Stagedesk capture", kAudioAggregateDeviceUIDKey: UUID().uuidString,
    kAudioAggregateDeviceIsPrivateKey: true, kAudioAggregateDeviceIsStackedKey: false, kAudioAggregateDeviceTapAutoStartKey: true,
    kAudioAggregateDeviceTapListKey: [[kAudioSubTapUIDKey: d.uuid.uuidString, kAudioSubTapDriftCompensationKey: true]]
  ]
  e = AudioHardwareCreateAggregateDevice(desc as CFDictionary, &agg)
  guard e == noErr else { status("error \(e)"); teardown(); return }
  e = AudioDeviceCreateIOProcIDWithBlock(&proc, agg, ioq) { _, input, _, _, _ in
    let b = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input))
    guard let first = b.first, let p0 = first.mData?.assumingMemoryBound(to: Float.self) else { return }
    let ch = Int(first.mNumberChannels), n = Int(first.mDataByteSize) / 4 / max(1, ch)
    let p1 = b.count > 1 ? b[1].mData?.assumingMemoryBound(to: Float.self) : nil
    var chunk = [Int16](); chunk.reserveCapacity(n * 2); var sound = false
    for i in 0..<n {
      let l = p0[i * ch], r = p1 != nil ? p1![i] : (ch > 1 ? p0[i * ch + 1] : l)
      if l != 0 || r != 0 { sound = true }
      chunk.append(Int16(max(-1, min(1, l)) * 32767)); chunk.append(Int16(max(-1, min(1, r)) * 32767))
    }
    q.async {
      if sound && !heard { heard = true; status("on") }
      out.append(contentsOf: chunk); push(rate: rate)
    }
  }
  if e == noErr { e = AudioDeviceStart(agg, proc) }
  guard e == noErr else { status("error \(e)"); teardown(); return }
  current = ids; heard = false; status("silent")
}
func update() {
  let ids = Set(audioProcs().filter { target == "all" || $0.key == target }.map(\.id))
  if ids != current { build(ids) }
}

signal(SIGTERM, SIG_IGN)
let term = DispatchSource.makeSignalSource(signal: SIGTERM, queue: q); term.setEventHandler { quit() }; term.resume()
ws.resume(); listen()
let timer = DispatchSource.makeTimerSource(queue: q)
if tone {
  var ph = 0.0; status("on")
  let t0 = DispatchTime.now().uptimeNanoseconds; var sent = 0
  timer.setEventHandler {
    let due = Int(Double(DispatchTime.now().uptimeNanoseconds - t0) * 48000 / 1e9)
    while sent < due { out.append(Int16(sin(ph) * 8000)); out.append(Int16(sin(ph * 1.5) * 8000)); ph += 2 * .pi * 440 / 48000; sent += 1 }
    push(rate: 48000)
  }
  timer.schedule(deadline: .now(), repeating: .milliseconds(10))
} else {
  status("waiting")
  timer.setEventHandler { update() }
  timer.schedule(deadline: .now() + .milliseconds(200), repeating: 1)
}
timer.resume()
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
app.run()
