// Decode only the standalone JPEG image already admitted by the Pika PDF reader.
import CoreGraphics
import Foundation
import ImageIO

let arguments = CommandLine.arguments
guard arguments.count == 3,
      let width = Int(arguments[1]), let height = Int(arguments[2]),
      (1...2400).contains(width), (1...2400).contains(height), width * height <= 3_000_000
else { throw CocoaError(.coderInvalidValue) }

let jpeg = FileHandle.standardInput.readDataToEndOfFile()
guard jpeg.count <= 16 * 1024 * 1024,
      let source = CGImageSourceCreateWithData(jpeg as CFData, nil),
      CGImageSourceGetType(source) as String? == "public.jpeg",
      CGImageSourceGetCount(source) == 1
else { throw CocoaError(.coderInvalidValue) }

// Ignore EXIF orientation. The page reader establishes orientation from the visible QR.
let options = [kCGImageSourceCreateThumbnailFromImageAlways: true,
               kCGImageSourceCreateThumbnailWithTransform: false,
               kCGImageSourceThumbnailMaxPixelSize: max(width, height) + 1] as CFDictionary
guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options),
      CGImageSourceGetStatusAtIndex(source, 0) == .statusComplete
else { throw CocoaError(.coderInvalidValue) }

let gray = CGColorSpaceCreateDeviceGray()
var bytes = Data(count: width * height)
try bytes.withUnsafeMutableBytes { raw in
    guard let context = CGContext(data: raw.baseAddress, width: width, height: height,
                                  bitsPerComponent: 8, bytesPerRow: width,
                                  space: gray, bitmapInfo: CGImageAlphaInfo.none.rawValue)
    else { throw CocoaError(.coderInvalidValue) }
    context.interpolationQuality = .high
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
}
FileHandle.standardOutput.write(bytes)
