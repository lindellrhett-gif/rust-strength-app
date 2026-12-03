// Adds a heading above each App Store screenshot.
//
//   swift scripts/caption-screenshots.swift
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
// macOS only (AppKit). No packages to install.
import AppKit
import Foundation

struct Caption: Decodable {
  let file: String
  let heading: String
  let accent: String?
  let sub: String?
}

let W: CGFloat = 1290
let H: CGFloat = 2796
let background = NSColor(srgbRed: 0x0B / 255, green: 0x0D / 255, blue: 0x10 / 255, alpha: 1)
let textColour = NSColor(srgbRed: 0xF2 / 255, green: 0xF5 / 255, blue: 0xF8 / 255, alpha: 1)
let accentColour = NSColor(srgbRed: 0x4F / 255, green: 0x8C / 255, blue: 0xFF / 255, alpha: 1)
let mutedColour = NSColor(srgbRed: 0x9A / 255, green: 0xA7 / 255, blue: 0xB4 / 255, alpha: 1)
let borderColour = NSColor(srgbRed: 0x2A / 255, green: 0x32 / 255, blue: 0x3C / 255, alpha: 1)

let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
let shots = root.appendingPathComponent("store/screenshots")
let rawDir = shots.appendingPathComponent("raw")
let outDir = shots.appendingPathComponent("appstore")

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
  let font = NSFont.systemFont(ofSize: 104, weight: .heavy)
  let s = NSMutableAttributedString(string: c.heading, attributes: [
    .font: font, .foregroundColor: textColour, .paragraphStyle: para, .kern: -1.5,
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
    .font: NSFont.systemFont(ofSize: 50, weight: .medium), .foregroundColor: mutedColour, .paragraphStyle: para,
  ])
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

  var y = centred(headingText(c), top: 170, width: W - 160)
  if let sub = c.sub { y = centred(subText(sub), top: y + 34, width: W - 200) }

  // The screenshot: 86% of the width, rounded, running off the bottom edge.
  let shotW = W * 0.86
  let shotH = shotW * CGFloat(cg.height) / CGFloat(cg.width)
  let shotTop = y + 90
  let frame = NSRect(x: (W - shotW) / 2, y: H - shotTop - shotH, width: shotW, height: shotH)
  let radius: CGFloat = 72
  let path = NSBezierPath(roundedRect: frame, xRadius: radius, yRadius: radius)
  NSGraphicsContext.saveGraphicsState()
  path.addClip()
  NSImage(cgImage: cg, size: frame.size).draw(in: frame)
  NSGraphicsContext.restoreGraphicsState()
  borderColour.setStroke()
  path.lineWidth = 4
  path.stroke()

  NSGraphicsContext.restoreGraphicsState()
  guard let png = rep.representation(using: .png, properties: [:]) else { return }
  let name = String(format: "%d-%@", index + 1, (c.file as NSString).deletingPathExtension.replacingOccurrences(
    of: "^[0-9]+-", with: "", options: .regularExpression)) + ".png"
  try png.write(to: outDir.appendingPathComponent(name))
  print("Wrote store/screenshots/appstore/\(name)")
}

let data = try Data(contentsOf: shots.appendingPathComponent("captions.json"))
let captions = try JSONDecoder().decode([Caption].self, from: data)
try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
for (i, c) in captions.enumerated() {
  if !FileManager.default.fileExists(atPath: rawDir.appendingPathComponent(c.file).path) {
    print("Skipped \(c.file): not in store/screenshots/raw/ yet")
    continue
  }
  try render(c, index: i)
}
