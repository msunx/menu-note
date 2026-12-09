#import <Cocoa/Cocoa.h>
#import <FinderSync/FinderSync.h>
#import "MNNoteController.h"
#import "MNGlobalShortcut.h"

static CGFloat const MNPopoverWidth = 380.0;
static CGFloat const MNPopoverHeight = 480.0;

static NSImage *MNMenuBarIcon(NSColor *strokeColor, BOOL template) {
    NSImage *image = [NSImage imageWithSize:NSMakeSize(18, 18) flipped:NO drawingHandler:^BOOL(NSRect destinationRect) {
        (void)destinationRect;
        [strokeColor setStroke];

        NSBezierPath *leftCard = [NSBezierPath bezierPath];
        [leftCard moveToPoint:NSMakePoint(4.7, 10.7)];
        [leftCard lineToPoint:NSMakePoint(5.2, 15.7)];
        [leftCard lineToPoint:NSMakePoint(9.0, 15.3)];
        [leftCard lineToPoint:NSMakePoint(8.8, 11.0)];
        leftCard.lineWidth = 1.15;
        leftCard.lineJoinStyle = NSLineJoinStyleRound;
        [leftCard stroke];

        NSBezierPath *rightCard = [NSBezierPath bezierPath];
        [rightCard moveToPoint:NSMakePoint(9.1, 11.0)];
        [rightCard lineToPoint:NSMakePoint(9.5, 15.0)];
        [rightCard lineToPoint:NSMakePoint(13.2, 14.7)];
        [rightCard lineToPoint:NSMakePoint(13.0, 10.8)];
        rightCard.lineWidth = 1.15;
        rightCard.lineJoinStyle = NSLineJoinStyleRound;
        [rightCard stroke];

        NSBezierPath *pocket = [NSBezierPath bezierPathWithRoundedRect:NSMakeRect(2.1, 2.0, 13.8, 10.2) xRadius:3.0 yRadius:3.0];
        pocket.lineWidth = 1.35;
        [pocket stroke];

        NSBezierPath *lip = [NSBezierPath bezierPath];
        [lip moveToPoint:NSMakePoint(3.3, 10.8)];
        [lip curveToPoint:NSMakePoint(14.7, 10.8) controlPoint1:NSMakePoint(6.2, 11.4) controlPoint2:NSMakePoint(11.8, 11.4)];
        lip.lineWidth = 1.05;
        lip.lineCapStyle = NSLineCapStyleRound;
        [lip stroke];

        NSBezierPath *writing = [NSBezierPath bezierPath];
        [writing moveToPoint:NSMakePoint(5.0, 7.4)];
        [writing lineToPoint:NSMakePoint(11.9, 7.4)];
        [writing moveToPoint:NSMakePoint(5.0, 4.9)];
        [writing lineToPoint:NSMakePoint(9.8, 4.9)];
        writing.lineWidth = 1.25;
        writing.lineCapStyle = NSLineCapStyleRound;
        [writing stroke];
        return YES;
    }];
    image.template = template;
    return image;
}

@interface MNAppDelegate : NSObject <NSApplicationDelegate, NSPopoverDelegate, NSWindowDelegate>
@property(nonatomic, strong) NSStatusItem *statusItem;
@property(nonatomic, strong) NSPopover *popover;
@property(nonatomic, strong) MNNoteController *noteController;
@property(nonatomic, strong, nullable) NSWindow *editorWindow;
@property(nonatomic, strong) MNGlobalShortcut *globalShortcut;
@property(nonatomic, strong, nullable) id outsideClickMonitor;
@property(nonatomic, strong, nullable) NSTask *caffeinateTask;
@property(nonatomic) BOOL previewMode;
@end

@implementation MNAppDelegate

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    (void)notification;
    self.previewMode = [NSProcessInfo.processInfo.arguments containsObject:@"--preview"];
    [self configureApplicationMenu];

    self.noteController = [[MNNoteController alloc] initWithPreviewContent:self.previewMode];
    __weak typeof(self) weakSelf = self;
    self.noteController.quitHandler = ^{ [NSApp terminate:nil]; };
    self.noteController.dismissHandler = ^{ [weakSelf dismissNote]; };
    self.noteController.themeHandler = ^(NSString *theme) { [weakSelf applyTheme:theme]; };
    self.noteController.awakeHandler = ^(BOOL enabled) { [weakSelf setAwakeEnabled:enabled]; };
    self.noteController.finderExtensionHandler = ^{ [FIFinderSyncController showExtensionManagementInterface]; };
    self.noteController.windowModeHandler = ^(BOOL expanded) { [weakSelf switchToExpanded:expanded]; };
    [self.noteController setFinderExtensionEnabled:FIFinderSyncController.extensionEnabled];
    [self applyTheme:self.noteController.currentTheme];

    if (self.previewMode) {
        [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
        [self showEditorWindowOnScreen:NSScreen.mainScreen];
        return;
    }

    [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
    self.globalShortcut = [[MNGlobalShortcut alloc] initWithToggleHandler:^{ [weakSelf toggleNote:nil]; }];
    self.noteController.shortcutSettingsHandler = ^{
        if (NSApp.modalWindow) return;
        [NSApp activate];
        [weakSelf.globalShortcut showSettings];
        if (NSApp.active) [weakSelf openNote];
    };
    [self configureMenuBar];
    [self configurePopover];
}

- (void)applicationDidBecomeActive:(NSNotification *)notification {
    (void)notification;
    [self.noteController setFinderExtensionEnabled:FIFinderSyncController.extensionEnabled];
}

- (void)configureApplicationMenu {
    NSMenu *mainMenu = [NSMenu new];

    NSMenuItem *appRoot = [[NSMenuItem alloc] initWithTitle:@"Menu Note" action:nil keyEquivalent:@""];
    NSMenu *appMenu = [[NSMenu alloc] initWithTitle:@"Menu Note"];
    NSMenuItem *quit = [[NSMenuItem alloc] initWithTitle:@"退出 Menu Note" action:@selector(terminate:) keyEquivalent:@"q"];
    quit.target = NSApp;
    [appMenu addItem:quit];
    appRoot.submenu = appMenu;
    [mainMenu addItem:appRoot];

    NSMenuItem *editRoot = [[NSMenuItem alloc] initWithTitle:@"编辑" action:nil keyEquivalent:@""];
    NSMenu *editMenu = [[NSMenu alloc] initWithTitle:@"编辑"];
    NSArray<NSArray<NSString *> *> *definitions = @[
        @[@"撤销", NSStringFromSelector(@selector(undo:)), @"z"],
        @[@"重做", NSStringFromSelector(@selector(redo:)), @"Z"],
        @[@"剪切", NSStringFromSelector(@selector(cut:)), @"x"],
        @[@"复制", NSStringFromSelector(@selector(copy:)), @"c"],
        @[@"粘贴", NSStringFromSelector(@selector(paste:)), @"v"],
        @[@"全选", NSStringFromSelector(@selector(selectAll:)), @"a"]
    ];
    for (NSArray<NSString *> *definition in definitions) {
        NSMenuItem *item = [[NSMenuItem alloc] initWithTitle:definition[0] action:NSSelectorFromString(definition[1]) keyEquivalent:definition[2].lowercaseString];
        item.target = nil;
        if ([definition[0] isEqualToString:@"重做"]) item.keyEquivalentModifierMask = NSEventModifierFlagCommand | NSEventModifierFlagShift;
        [editMenu addItem:item];
    }
    editRoot.submenu = editMenu;
    [mainMenu addItem:editRoot];
    NSApp.mainMenu = mainMenu;
}

- (void)configureMenuBar {
    self.statusItem = [NSStatusBar.systemStatusBar statusItemWithLength:NSSquareStatusItemLength];
    NSStatusBarButton *button = self.statusItem.button;
    button.target = self;
    button.action = @selector(toggleNote:);
    [self updateMenuBarAwakeState:NO];
}

- (void)configurePopover {
    self.popover = [NSPopover new];
    self.popover.behavior = NSPopoverBehaviorTransient;
    self.popover.animates = !NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion;
    self.popover.delegate = self;
}

- (void)toggleNote:(id)sender {
    (void)sender;
    if (self.editorWindow.visible || self.popover.shown) [self dismissNote];
    else [self openNote];
}

- (void)dismissNote {
    if (self.previewMode) {
        [self.editorWindow performClose:nil];
    } else if (self.editorWindow.visible) {
        [self.editorWindow orderOut:nil];
    } else if (self.popover.shown) {
        [self.popover performClose:nil];
    }
}

- (void)openNote {
    if (self.noteController.expanded) {
        if (self.editorWindow.isKeyWindow) return;
        NSScreen *screen = self.statusItem.button.window.screen ?: NSScreen.mainScreen;
        for (NSScreen *candidate in NSScreen.screens) {
            if (NSMouseInRect(NSEvent.mouseLocation, candidate.frame, NO)) {
                screen = candidate;
                break;
            }
        }
        [self showEditorWindowOnScreen:screen];
    } else {
        [NSApp activate];
        if (!self.popover.shown) [self showPopover];
        else [self.noteController.view.window makeKeyWindow];
    }
}

- (void)showPopover {
    [self.noteController.view setFrameSize:NSMakeSize(MNPopoverWidth, MNPopoverHeight)];
    self.popover.contentViewController = self.noteController;
    self.popover.contentSize = NSMakeSize(MNPopoverWidth, MNPopoverHeight);
    NSStatusBarButton *button = self.statusItem.button;
    [self.popover showRelativeToRect:button.bounds ofView:button preferredEdge:NSRectEdgeMinY];
}

- (void)popoverDidShow:(NSNotification *)notification {
    (void)notification;
    NSWindow *popoverWindow = self.popover.contentViewController.view.window;
    popoverWindow.opaque = NO;
    popoverWindow.backgroundColor = NSColor.clearColor;
    [popoverWindow makeKeyWindow];
}

- (void)switchToExpanded:(BOOL)expanded {
    if (self.noteController.expanded == expanded) return;
    NSScreen *screen = self.noteController.view.window.screen ?: NSScreen.mainScreen;
    self.noteController.expanded = expanded;
    if (self.previewMode) {
        [self showEditorWindowOnScreen:screen];
    } else if (expanded) {
        BOOL animates = self.popover.animates;
        self.popover.animates = NO;
        [self.popover close];
        self.popover.contentViewController = nil;
        self.popover.animates = animates;
        [self showEditorWindowOnScreen:screen];
    } else {
        [self.editorWindow orderOut:nil];
        self.editorWindow.contentViewController = nil;
        [self showPopover];
    }
}

- (void)showEditorWindowOnScreen:(NSScreen *)screen {
    BOOL expanded = self.noteController.expanded;
    NSSize size = expanded ? NSMakeSize(1120, 800) : NSMakeSize(MNPopoverWidth, MNPopoverHeight);
    NSWindowStyleMask style = NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskResizable;
    if (expanded) style |= NSWindowStyleMaskFullSizeContentView;
    if (self.previewMode) style |= NSWindowStyleMaskMiniaturizable;
    NSWindow *window = self.editorWindow;
    if (!window) {
        window = [[NSWindow alloc] initWithContentRect:(NSRect){NSZeroPoint, size} styleMask:style backing:NSBackingStoreBuffered defer:NO];
        window.releasedWhenClosed = NO;
        if (!self.previewMode) window.delegate = self;
        window.title = self.previewMode ? @"Menu Note · 界面预览" : @"Menu Note";
        window.collectionBehavior = NSWindowCollectionBehaviorMoveToActiveSpace | NSWindowCollectionBehaviorFullScreenAuxiliary;
        window.contentMinSize = NSMakeSize(MNPopoverWidth, 300);
        self.editorWindow = window;
    } else if (self.previewMode) {
        window.styleMask = style;
    } else {
        size = [window contentRectForFrameRect:window.frame].size;
    }
    window.titleVisibility = expanded ? NSWindowTitleHidden : NSWindowTitleVisible;
    window.titlebarAppearsTransparent = expanded;
    window.titlebarSeparatorStyle = expanded ? NSTitlebarSeparatorStyleNone : NSTitlebarSeparatorStyleAutomatic;
    [window standardWindowButton:NSWindowCloseButton].hidden = expanded;
    [window standardWindowButton:NSWindowMiniaturizeButton].hidden = expanded;
    [window standardWindowButton:NSWindowZoomButton].hidden = expanded;
    NSRect visible = expanded ? NSInsetRect(screen.visibleFrame, 16, 16) : screen.visibleFrame;
    NSRect frame = [window frameRectForContentRect:(NSRect){NSZeroPoint, size}];
    frame.size.width = MIN(NSWidth(frame), NSWidth(visible));
    frame.size.height = MIN(NSHeight(frame), NSHeight(visible));
    frame.origin = NSMakePoint(round(NSMidX(visible) - NSWidth(frame) / 2), round(NSMidY(visible) - NSHeight(frame) / 2));
    [self.noteController.view setFrameSize:[window contentRectForFrameRect:frame].size];
    if (window.contentViewController != self.noteController) window.contentViewController = self.noteController;
    [window setFrame:frame display:YES];
    [NSApp activate];
    [window makeKeyAndOrderFront:nil];
}

- (void)windowDidBecomeKey:(NSNotification *)notification {
    NSWindow *window = notification.object;
    if (self.outsideClickMonitor) return;
    NSEventMask clicks = NSEventMaskLeftMouseDown | NSEventMaskRightMouseDown | NSEventMaskOtherMouseDown;
    self.outsideClickMonitor = [NSEvent addGlobalMonitorForEventsMatchingMask:clicks handler:^(NSEvent *event) {
        (void)event;
        if (!NSMouseInRect(NSEvent.mouseLocation, window.frame, NO)) [window orderOut:nil];
    }];
}

- (void)windowDidResignKey:(NSNotification *)notification {
    if (self.outsideClickMonitor) [NSEvent removeMonitor:self.outsideClickMonitor];
    self.outsideClickMonitor = nil;
    NSWindow *window = notification.object;
    if (window.visible) [window orderOut:nil];
}

- (void)applyTheme:(NSString *)theme {
    NSAppearanceName name = [theme isEqualToString:@"dark"] ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua;
    NSApp.appearance = [NSAppearance appearanceNamed:name];
}

- (void)updateMenuBarAwakeState:(BOOL)enabled {
    NSStatusBarButton *button = self.statusItem.button;
    button.contentTintColor = nil;
    button.image = enabled ? MNMenuBarIcon(NSColor.systemOrangeColor, NO) : MNMenuBarIcon(NSColor.blackColor, YES);
    button.toolTip = enabled ? @"Menu Note · 正在保持 Mac 唤醒" : @"Menu Note · 临时记事";
    button.accessibilityLabel = enabled ? @"打开 Menu Note，正在保持 Mac 唤醒" : @"打开 Menu Note";
}

- (void)updateAwakeState:(BOOL)enabled {
    [self.noteController setAwakeEnabled:enabled];
    [self updateMenuBarAwakeState:enabled];
}

- (void)setAwakeEnabled:(BOOL)enabled {
    if (enabled) {
        if (self.caffeinateTask.isRunning) {
            [self updateAwakeState:YES];
            return;
        }

        NSTask *task = [NSTask new];
        task.executableURL = [NSURL fileURLWithPath:@"/usr/bin/caffeinate"];
        NSString *processID = [NSString stringWithFormat:@"%d", NSProcessInfo.processInfo.processIdentifier];
        task.arguments = @[@"-i", @"-w", processID];
        __weak typeof(self) weakSelf = self;
        task.terminationHandler = ^(NSTask *finishedTask) {
            dispatch_async(dispatch_get_main_queue(), ^{
                typeof(self) strongSelf = weakSelf;
                if (!strongSelf || strongSelf.caffeinateTask != finishedTask) return;
                strongSelf.caffeinateTask = nil;
                [strongSelf updateAwakeState:NO];
            });
        };

        NSError *error = nil;
        if (![task launchAndReturnError:&error]) {
            NSLog(@"无法启动 caffeinate：%@", error.localizedDescription);
            [self updateAwakeState:NO];
            return;
        }
        self.caffeinateTask = task;
        [self updateAwakeState:YES];
        return;
    }

    NSTask *task = self.caffeinateTask;
    self.caffeinateTask = nil;
    if (task.isRunning) [task terminate];
    [self updateAwakeState:NO];
}

- (void)applicationWillTerminate:(NSNotification *)notification {
    (void)notification;
    NSTask *task = self.caffeinateTask;
    self.caffeinateTask = nil;
    if (task.isRunning) [task terminate];
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)sender {
    (void)sender;
    return self.previewMode;
}

@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        (void)argc;
        (void)argv;
        NSApplication *application = NSApplication.sharedApplication;
        MNAppDelegate *delegate = [MNAppDelegate new];
        application.delegate = delegate;
        [application run];
    }
    return 0;
}
