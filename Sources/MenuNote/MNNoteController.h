#import <Cocoa/Cocoa.h>

NS_ASSUME_NONNULL_BEGIN

@interface MNNoteController : NSViewController

@property(nonatomic, copy, nullable) void (^quitHandler)(void);
@property(nonatomic, copy, nullable) void (^dismissHandler)(void);
@property(nonatomic, copy, nullable) void (^themeHandler)(NSString *theme);
@property(nonatomic, copy, nullable) void (^awakeHandler)(BOOL enabled);
@property(nonatomic, copy, nullable) void (^finderExtensionHandler)(void);
@property(nonatomic, copy, nullable) void (^windowModeHandler)(BOOL expanded);
@property(nonatomic, copy, nullable) void (^shortcutSettingsHandler)(void);
@property(nonatomic) BOOL expanded;
@property(nonatomic, copy, readonly) NSString *currentTheme;

- (instancetype)initWithPreviewContent:(BOOL)previewContent;
- (void)setAwakeEnabled:(BOOL)enabled;
- (void)setFinderExtensionEnabled:(BOOL)enabled;

@end

NS_ASSUME_NONNULL_END
