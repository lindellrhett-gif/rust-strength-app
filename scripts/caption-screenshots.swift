// Adds a heading above each App Store screenshot.
//
//   swift scripts/caption-screenshots.swift        (App Store)
//   swift scripts/caption-screenshots.swift play   (Google Play)
//
// Reads store/screenshots/captions.json, which lists each screen in order:
//   [{ "file": "1-suggestion.png", "heading": "Know what to lift next",
//      "accent": "lift next", "sub": "A weight for every set" }, ...]
// Each "file" is looked for in store/screenshots/raw/. The finished images
// are written to store/screenshots/appstore/, 1290 x 2796 (Apple's 6.9-inch
// size): the heading at the top on the app's own background, the words in
// "accent" in the app's blue, an optional line under it, and the screenshot
// below with rounded corners, running off the bottom edge.
//
// With `play`, the screens come from store/screenshots/raw-play/ (shot on the
// Android emulator) and go to store/screenshots/play/ at 1080 x 1920, the 9:16
// size Google Play shows best, laid out the same way at a smaller scale.
//
// macOS only (AppKit). No packages to install.
import AppKit
import Foundation
import ImageIO

struct Caption: Decodable {
  let file: String
  let heading: String
  let accent: String?
  let sub: String?
}

let play = CommandLine.arguments.dropFirst().first == "play"
let W: CGFloat = play ? 1080 : 1290
let H: CGFloat = play ? 1920 : 2796
/** Text and spacing were set for the App Store width; Play scales them down. */
let k: CGFloat = W / 1290
let background = NSColor(srgbRed: 0x0B / 255, green: 0x0D / 255, blue: 0x10 / 255, alpha: 1)
let textColour = NSColor(srgbRed: 0xF2 / 255, green: 0xF5 / 255, blue: 0xF8 / 255, alpha: 1)
let accentColour = NSColor(srgbRed: 0x4F / 255, green: 0x8C / 255, blue: 0xFF / 255, alpha: 1)
let mutedColour = NSColor(srgbRed: 0x9A / 255, green: 0xA7 / 255, blue: 0xB4 / 255, alpha: 1)
let borderColour = NSColor(srgbRed: 0x2A / 255, green: 0x32 / 255, blue: 0x3C / 255, alpha: 1)

let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
let shots = root.appendingPathComponent("store/screenshots")
let rawDir = shots.appendingPathComponent(play ? "raw-play" : "raw")
let outDir = shots.appendingPathComponent(play ? "play" : "appstore")

func centred(_ string: NSAttributedString, top: CGFloat, width: CGFloat) -> CGFloat {
  let box = NSRect(x: (W - width) / 2, y: 0, width: width, height: 2000)
  let size = string.boundingRect(with: box.size, options: [.usesLineFragmentOrigin, .usesFontLeading]).size
  let rect = NSRect(x: (W - width) / 2, y: H - top - ceil(size.height), width: width, height: ceil(size.height))
  string.draw(with: rect, options: [.usesLineFragmentOrigin, .usesFontLeading])
  return top + ceil(size.height)
}

func headingText(_ c: Caption) -> NSAttributedString {
  let para = NSMutableParagraphStyle()
  para.alignment = .center
  para.lineHeightMultiple = 1.02
  let font = NSFont.systemFont(ofSize: 104 * k, weight: .heavy)
  let s = NSMutableAttributedString(string: c.heading, attributes: [
    .font: font, .foregroundColor: textColour, .paragraphStyle: para, .kern: -1.5 * k,
  ])
  if let accent = c.accent, let r = c.heading.range(of: accent) {
    s.addAttribute(.foregroundColor, value: accentColour, range: NSRange(r, in: c.heading))
  }
  return s
}

func subText(_ text: String) -> NSAttributedString {
  let para = NSMutableParagraphStyle()
  para.alignment = .center
  return NSAttributedString(string: text, attributes: [
    .font: NSFont.systemFont(ofSize: 50 * k, weight: .medium), .foregroundColor: mutedColour, .paragraphStyle: para,
  ])
}

/**
 * Both stores refuse screenshots with an alpha channel, even a fully opaque
 * one, and AppKit only draws into bitmaps that have one. So the finished
 * picture is copied onto a canvas with no alpha and written from there,
 * which gives a 24-bit RGB PNG.
 */
func writeOpaquePNG(_ rep: NSBitmapImageRep, to url: URL) throws {
  let fail = NSError(domain: "caption", code: 2, userInfo: [NSLocalizedDescriptionKey: "Can't write \(url.path)"])
  // Same colour space as the drawing, so the pixels are copied, not converted.
  guard let drawn = rep.cgImage, let space = drawn.colorSpace ?? CGColorSpace(name: CGColorSpace.sRGB),
        let ctx = CGContext(data: nil, width: drawn.width, height: drawn.height, bitsPerComponent: 8, bytesPerRow: 0,
                            space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
  else { throw fail }
  ctx.draw(drawn, in: CGRect(x: 0, y: 0, width: drawn.width, height: drawn.height))
  guard let opaque = ctx.makeImage(),
        let dest = CGImageDestinationCreateWithURL(url as CFURL, "public.png" as CFString, 1, nil)
  else { throw fail }
  CGImageDestinationAddImage(dest, opaque, nil)
  if !CGImageDestinationFinalize(dest) { throw fail }
}

func render(_ c: Caption, index: Int) throws {
  let input = rawDir.appendingPathComponent(c.file)
  guard let shot = NSImage(contentsOf: input), let cg = shot.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    throw NSError(domain: "caption", code: 1, userInfo: [NSLocalizedDescriptionKey: "Can't read \(input.path)"])
  }
  guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(W), pixelsHigh: Int(H), bitsPerSample: 8,
                                   samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
                                   bytesPerRow: 0, bitsPerPixel: 0) else { return }
  rep.size = NSSize(width: W, height: H)
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)

  background.setFill()
  NSRect(x: 0, y: 0, width: W, height: H).fill()

  var y = centred(headingText(c), top: 170 * k, width: W - 160 * k)
  if let sub = c.sub { y = centred(subText(sub), top: y + 34 * k, width: W - 200 * k) }

  // The screenshot: 86% of the width, rounded, running off the bottom edge.
  // Play's 9:16 is too short for that to keep the tab bar, so there the whole
  // screen is shrunk to fit above a bottom margin instead.
  let shotTop = y + 90 * k
  let aspect = CGFloat(cg.height) / CGFloat(cg.width)
  let shotW = play ? min(W * 0.86, (H - shotTop - 70 * k) / aspect) : W * 0.86
  let shotH = shotW * aspect
  let frame = NSRect(x: (W - shotW) / 2, y: H - shotTop - shotH, width: shotW, height: shotH)
  let radius: CGFloat = 72 * k
  let path = NSBezierPath(roundedRect: frame, xRadius: radius, yRadius: radius)
  NSGraphicsContext.saveGraphicsState()
  path.addClip()
  NSImage(cgImage: cg, size: frame.size).draw(in: frame)
  NSGraphicsContext.restoreGraphicsState()
  borderColour.setStroke()
  path.lineWidth = 4 * k
  path.stroke()

  NSGraphicsContext.restoreGraphicsState()
  let name = String(format: "%d-%@", index + 1, (c.file as NSString).deletingPathExtension.replacingOccurrences(
    of: "^[0-9]+-", with: "", options: .regularExpression)) + ".png"
  try writeOpaquePNG(rep, to: outDir.appendingPathComponent(name))
  print("Wrote store/screenshots/\(outDir.lastPathComponent)/\(name)")
}

let data = try Data(contentsOf: shots.appendingPathComponent("captions.json"))
let captions = try JSONDecoder().decode([Caption].self, from: data)
try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
for (i, c) in captions.enumerated() {
  if !FileManager.default.fileExists(atPath: rawDir.appendingPathComponent(c.file).path) {
    print("Skipped \(c.file): not in store/screenshots/\(rawDir.lastPathComponent)/ yet")
    continue
  }
  try render(c, index: i)
}
