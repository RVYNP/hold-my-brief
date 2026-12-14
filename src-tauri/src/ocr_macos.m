#import <Foundation/Foundation.h>
#import <Vision/Vision.h>
#import <CoreGraphics/CoreGraphics.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

static double hmb_round3(double v) {
    if (v < 0.0) v = 0.0;
    if (v > 1.0) v = 1.0;
    return floor(v * 1000.0 + 0.5) / 1000.0;
}

static CGRect hmb_visible_box(CGPDFPageRef page) {
    CGRect mediaBox = CGRectStandardize(CGPDFPageGetBoxRect(page, kCGPDFMediaBox));
    CGRect cropBox = CGRectStandardize(CGPDFPageGetBoxRect(page, kCGPDFCropBox));
    CGRect visible = CGRectIntersection(mediaBox, cropBox);
    if (CGRectIsNull(visible) || CGRectIsEmpty(visible)) {
        return mediaBox;
    }
    return visible;
}

char *hmb_ocr_pdf_page(const char *pdf_path, int page_num) {
    if (!pdf_path || page_num < 1) {
        return NULL;
    }
    @autoreleasepool {
        NSString *pathStr = [NSString stringWithUTF8String:pdf_path];
        if (!pathStr) return NULL;
        NSURL *url = [NSURL fileURLWithPath:pathStr];
        CGPDFDocumentRef cgDoc = CGPDFDocumentCreateWithURL((__bridge CFURLRef)url);
        if (!cgDoc) return NULL;
        if ((size_t)page_num > CGPDFDocumentGetNumberOfPages(cgDoc)) {
            CGPDFDocumentRelease(cgDoc);
            return NULL;
        }
        CGPDFPageRef page = CGPDFDocumentGetPage(cgDoc, (size_t)page_num);
        if (!page) {
            CGPDFDocumentRelease(cgDoc);
            return NULL;
        }

        CGRect visibleBox = hmb_visible_box(page);
        if (visibleBox.size.width <= 0 || visibleBox.size.height <= 0) {
            CGPDFDocumentRelease(cgDoc);
            return NULL;
        }

        int rawRotation = CGPDFPageGetRotationAngle(page);
        int rotation = ((rawRotation % 360) + 360) % 360;
        rotation = ((rotation + 45) / 90 * 90) % 360;
        BOOL quarterTurn = (rotation == 90 || rotation == 270);
        CGFloat displayWidth = quarterTurn ? visibleBox.size.height : visibleBox.size.width;
        CGFloat displayHeight = quarterTurn ? visibleBox.size.width : visibleBox.size.height;

        CGFloat maxEdge = 1600.0;
        CGFloat longest = MAX(displayWidth, displayHeight);
        CGFloat scale = MIN(2.0, maxEdge / longest);
        size_t width = (size_t)MAX(1.0, round(displayWidth * scale));
        size_t height = (size_t)MAX(1.0, round(displayHeight * scale));

        CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
        if (!cs) {
            CGPDFDocumentRelease(cgDoc);
            return NULL;
        }
        CGContextRef ctx = CGBitmapContextCreate(
            NULL,
            width,
            height,
            8,
            0,
            cs,
            (CGBitmapInfo)kCGImageAlphaPremultipliedLast
        );
        CGColorSpaceRelease(cs);
        if (!ctx) {
            CGPDFDocumentRelease(cgDoc);
            return NULL;
        }

        CGContextSetRGBFillColor(ctx, 1.0, 1.0, 1.0, 1.0);
        CGContextFillRect(ctx, CGRectMake(0, 0, width, height));
        CGContextSetShouldAntialias(ctx, true);
        CGContextSetInterpolationQuality(ctx, kCGInterpolationHigh);

        CGContextSaveGState(ctx);
        CGContextScaleCTM(ctx, (CGFloat)width / displayWidth, (CGFloat)height / displayHeight);
        switch (rotation) {
            case 90:
                CGContextTranslateCTM(ctx, 0.0, visibleBox.size.width);
                CGContextRotateCTM(ctx, -M_PI_2);
                break;
            case 180:
                CGContextTranslateCTM(ctx, visibleBox.size.width, visibleBox.size.height);
                CGContextRotateCTM(ctx, M_PI);
                break;
            case 270:
                CGContextTranslateCTM(ctx, visibleBox.size.height, 0.0);
                CGContextRotateCTM(ctx, M_PI_2);
                break;
            default:
                break;
        }
        CGContextTranslateCTM(ctx, -visibleBox.origin.x, -visibleBox.origin.y);
        CGContextClipToRect(ctx, visibleBox);
        CGContextDrawPDFPage(ctx, page);
        CGContextRestoreGState(ctx);

        CGPDFDocumentRelease(cgDoc);

        CGImageRef cgImage = CGBitmapContextCreateImage(ctx);
        CGContextRelease(ctx);
        if (!cgImage) return NULL;

        VNRecognizeTextRequest *request = [[VNRecognizeTextRequest alloc] init];
        request.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
        request.usesLanguageCorrection = YES;

        VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithCGImage:cgImage options:@{}];
        NSError *err = nil;
        BOOL ok = [handler performRequests:@[request] error:&err];
        CGImageRelease(cgImage);
        if (!ok || err != nil) return NULL;

        NSMutableArray *items = [NSMutableArray arrayWithCapacity:request.results.count];
        for (VNRecognizedTextObservation *obs in request.results) {
            VNRecognizedText *top = [[obs topCandidates:1] firstObject];
            if (!top) continue;
            NSString *text = [top.string stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
            if (text.length == 0) continue;
            CGRect b = obs.boundingBox;
            double x = hmb_round3(b.origin.x);
            double y = hmb_round3(1.0 - b.origin.y - b.size.height);
            double w = hmb_round3(MAX(0.008, b.size.width));
            double h = hmb_round3(MAX(0.008, b.size.height));
            [items addObject:@{
                @"text": text,
                @"box": @[@(x), @(y), @(w), @(h)]
            }];
        }

        NSData *jsonData = [NSJSONSerialization dataWithJSONObject:items options:0 error:&err];
        if (!jsonData || err != nil) return NULL;
        char *out = (char *)malloc(jsonData.length + 1);
        if (!out) return NULL;
        memcpy(out, jsonData.bytes, jsonData.length);
        out[jsonData.length] = '\0';
        return out;
    }
}

void hmb_ocr_free(char *ptr) {
    if (ptr) {
        free(ptr);
    }
}

void hmb_ocr_warmup(void) {
    @autoreleasepool {
        CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
        if (!cs) return;
        CGContextRef ctx = CGBitmapContextCreate(NULL, 32, 32, 8, 0, cs, (CGBitmapInfo)kCGImageAlphaPremultipliedLast);
        CGColorSpaceRelease(cs);
        if (!ctx) return;
        CGContextSetRGBFillColor(ctx, 1.0, 1.0, 1.0, 1.0);
        CGContextFillRect(ctx, CGRectMake(0, 0, 32, 32));
        CGImageRef img = CGBitmapContextCreateImage(ctx);
        CGContextRelease(ctx);
        if (!img) return;
        VNRecognizeTextRequest *req = [[VNRecognizeTextRequest alloc] init];
        req.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
        req.usesLanguageCorrection = YES;
        VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithCGImage:img options:@{}];
        NSError *err = nil;
        [handler performRequests:@[req] error:&err];
        CGImageRelease(img);
    }
}
