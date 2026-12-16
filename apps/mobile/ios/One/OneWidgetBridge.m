#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(OneWidget, NSObject)
RCT_EXTERN_METHOD(selected:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(select:(NSString *)identifier card:(NSString *)card resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(publish:(NSString *)identifier card:(NSString *)card resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(finish:(BOOL)success)
@end
