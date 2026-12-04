#import <Cocoa/Cocoa.h>

@interface MNGlobalShortcut : NSObject
- (instancetype)initWithToggleHandler:(void (^)(void))toggleHandler;
- (void)showSettings;
@end
