import CoreGraphics
import Foundation
import ImageIO
let ctx = CGContext(data:nil,width:384,height:256,bitsPerComponent:8,bytesPerRow:0,space:CGColorSpace(name:CGColorSpace.sRGB)!,bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue)!
for (x,y,r,g,b) in [(0,0,0.1,0.2,0.9),(192,0,0.9,0.8,0.1),(0,128,0.9,0.1,0.1),(192,128,0.1,0.8,0.2)] {
  ctx.setFillColor(red:r,green:g,blue:b,alpha:1)
  ctx.fill(CGRect(x:x,y:y,width:192,height:128))
}
var seed: UInt32 = 1234
for y in stride(from:88,to:168,by:2) {
  for x in stride(from:72,to:312,by:2) {
    seed = seed &* 1664525 &+ 1013904223
    let shade = CGFloat(seed >> 24) / 255
    ctx.setFillColor(red:shade,green:shade,blue:shade,alpha:1)
    ctx.fill(CGRect(x:x,y:y,width:2,height:2))
  }
}
let url=URL(fileURLWithPath:CommandLine.arguments[1])
let dst=CGImageDestinationCreateWithURL(url as CFURL,"public.heic" as CFString,1,nil)!
CGImageDestinationAddImage(dst,ctx.makeImage()!,[kCGImagePropertyOrientation:6,kCGImageDestinationLossyCompressionQuality:0.95] as CFDictionary)
guard CGImageDestinationFinalize(dst) else { fatalError("encode HEIC") }
