// Paints over other people's names in a screenshot, before it goes in the
// App Store, and writes made-up ones in the same place, font and colour.
//
//   swift scripts/replace-names.swift <image.png> <edits.json>
//
// The image is changed in place. edits.json is a list of edits in pixels:
//   { "kind": "circle", "cx": 362, "cy": 416, "r": 62, "fill": "#1C222A",
//     "text": "M", "size": 63, "weight": "heavy", "color": "#F2F5F8" }
//   { "kind": "text", "x": 160, "cy": 1879, "w": 190, "h": 64, "fill": "#0B0D10",
//     "text": "maddie", "size": 45, "weight": "bold", "color": "#F2F5F8",
//     "align": "left" }          // "left" starts at x; "center" centres on x
// macOS only (AppKit).
import AppKit
import Foundation

struct Edit: Decodable {
  let kind: String
  let cx: CGFloat?, cy: CGFloat, r: CGFloat?
  let x: CGFloat?, w: CGFloat?, h: CGFloat?
  let fill: String, text: String, size: CGFloat, weight: String, color: String
  let align: String?
}

func colour(_ hex: String) -> NSColor {
  let v = Int(hex.dropFirst(), radix: 16) ?? 0
  return NSColor(srgbRed: CGFloat((v >> 16) & 255) / 255, green: CGFloat((v >> 8) & 255) / 255,
                 blue: CGFloat(v & 255) / 255, alpha: 1)
}

func weight(_ name: String) -> NSFont.Weight {
  switch name {
  case "heavy": return .heavy
  case "bold": return .bold
  case "semibold": return .semibold
  default: return .regular
  }
}

let args = CommandLine.arguments
let imageURL = URL(fileURLWithPath: args[1])
let edits = try JSONDecoder().decode([Edit].self, from: Data(contentsOf: URL(fileURLWithPath: args[2])))
guard let source = NSImage(contentsOf: imageURL),
      let cg = source.cgImage(forProposedRect: nil, context: nil, hints: nil) else { fatalError("can't read image") }
let W = CGFloat(cg.width), H = CGFloat(cg.height)
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: cg.width, pixelsHigh: cg.height, bitsPerSample: 8,
                           samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
                           bytesPerRow: 0, bitsPerPixel: 0)!
rep.size = NSSize(width: W, height: H)
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
NSImage(cgImage: cg, size: NSSize(width: W, height: H)).draw(in: NSRect(x: 0, y: 0, width: W, height: H))

for e in edits {
  let font = NSFont.systemFont(ofSize: e.size, weight: weight(e.weight))
  let label = NSAttributedString(string: e.text, attributes: [.font: font, .foregroundColor: colour(e.color)])
  let size = label.size()
  let y = H - e.cy  // AppKit counts from the bottom
  colour(e.fill).setFill()
  if e.kind == "circle", let cx = e.cx, let r = e.r {
    NSBezierPath(ovalIn: NSRect(x: cx - r, y: y - r, width: 2 * r, height: 2 * r)).fill()
    label.draw(at: NSPoint(x: cx - size.width / 2, y: y - size.height / 2))
  } else if let x = e.x, let w = e.w, let h = e.h {
    let left = e.align == "center" ? x - w / 2 : x
    NSRect(x: left, y: y - h / 2, width: w, height: h).fill()
    let textX = e.align == "center" ? x - size.width / 2 : x
    label.draw(at: NSPoint(x: textX, y: y - size.height / 2))
  }
}
NSGraphicsContext.restoreGraphicsState()
try rep.representation(using: .png, properties: [:])!.write(to: imageURL)
print("Replaced \(edits.count) names in \(imageURL.lastPathComponent)")
