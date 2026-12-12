// Local macOS Vision benchmark for the fixed synthetic scan. Reads grayscale crops over stdin.
import Foundation
import Vision

struct Crop: Decodable {
    let id: String
    let width: Int
    let height: Int
    let pixels: Data
}

struct Line: Encodable {
    let text: String
    let x: Double
    let top: Double
    let confidence: Float
}

struct Result: Encodable {
    let id: String
    let lines: [Line]
}

let crops = try JSONDecoder().decode([Crop].self, from: FileHandle.standardInput.readDataToEndOfFile())
let results = try crops.map { crop in
    guard crop.width > 0, crop.height > 0, crop.width <= 4096, crop.height <= 4096,
          crop.pixels.count == crop.width * crop.height,
          let provider = CGDataProvider(data: crop.pixels as CFData),
          let image = CGImage(width: crop.width, height: crop.height, bitsPerComponent: 8,
                              bitsPerPixel: 8, bytesPerRow: crop.width, space: CGColorSpaceCreateDeviceGray(),
                              bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
                              provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
    else { throw CocoaError(.coderInvalidValue) }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    request.recognitionLanguages = ["en-US"]
    try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
    let lines = (request.results ?? []).compactMap { observation -> Line? in
        guard let best = observation.topCandidates(1).first else { return nil }
        return Line(text: best.string, x: observation.boundingBox.minX,
                    top: 1 - observation.boundingBox.maxY, confidence: best.confidence)
    }
    return Result(id: crop.id, lines: lines.sorted { $0.top < $1.top })
}
FileHandle.standardOutput.write(try JSONEncoder().encode(results))
