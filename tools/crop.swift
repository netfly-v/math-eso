// Обрезка фото тетради с учётом EXIF-поворота (sips не умеет смещать обрезку).
// Сборка: swiftc -O tools/crop.swift -o tools/crop
// crop <in> --info                  → печатает "ширина высота" после поворота
// crop <in> <out> <x> <y> <w> <h>   → вырезка в пикселях от левого верхнего угла (JPEG без EXIF-поворота)
import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

func fail(_ msg: String) -> Never {
  FileHandle.standardError.write((msg + "\n").data(using: .utf8)!)
  exit(2)
}

let a = CommandLine.arguments
guard a.count >= 3 else { fail("usage: crop <in> --info | crop <in> <out> <x> <y> <w> <h>") }
guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: a[1]) as CFURL, nil) else { fail("cannot open \(a[1])") }
let opts: [CFString: Any] = [
  kCGImageSourceCreateThumbnailFromImageAlways: true,
  kCGImageSourceCreateThumbnailWithTransform: true,
  kCGImageSourceThumbnailMaxPixelSize: 100000
]
guard let img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { fail("cannot decode \(a[1])") }

if a[2] == "--info" {
  print("\(img.width) \(img.height)")
  exit(0)
}
guard a.count == 7, let x = Int(a[3]), let y = Int(a[4]), let w = Int(a[5]), let h = Int(a[6]) else {
  fail("usage: crop <in> <out> <x> <y> <w> <h>")
}
let r = CGRect(x: x, y: y, width: min(w, img.width - x), height: min(h, img.height - y))
guard let c = img.cropping(to: r) else { fail("bad crop rect") }
guard let dst = CGImageDestinationCreateWithURL(URL(fileURLWithPath: a[2]) as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { fail("cannot write \(a[2])") }
CGImageDestinationAddImage(dst, c, [kCGImageDestinationLossyCompressionQuality: 0.92] as CFDictionary)
CGImageDestinationFinalize(dst)
print("\(a[2]) \(c.width)x\(c.height) from \(img.width)x\(img.height)")
