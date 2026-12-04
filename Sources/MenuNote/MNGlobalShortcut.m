#import "MNGlobalShortcut.h"
#import <Carbon/Carbon.h>

static NSString * const MNShortcutDefaultsKey = @"MenuNoteOpenShortcut";
static const OSType MNShortcutSignature = 'MNOp';

static UInt32 MNShortcutModifiers(NSEventModifierFlags flags) {
    UInt32 modifiers = 0;
    if (flags & NSEventModifierFlagControl) modifiers |= controlKey;
    if (flags & NSEventModifierFlagOption) modifiers |= optionKey;
    if (flags & NSEventModifierFlagShift) modifiers |= shiftKey;
    if (flags & NSEventModifierFlagCommand) modifiers |= cmdKey;
    return modifiers;
}

static NSString *MNModifierSymbols(UInt32 modifiers) {
    NSMutableString *symbols = [NSMutableString string];
    if (modifiers & controlKey) [symbols appendString:@"⌃"];
    if (modifiers & optionKey) [symbols appendString:@"⌥"];
    if (modifiers & shiftKey) [symbols appendString:@"⇧"];
    if (modifiers & cmdKey) [symbols appendString:@"⌘"];
    return symbols;
}

static NSString *MNKeyName(UInt16 code) {
    const UInt16 functionKeys[] = {kVK_F1, kVK_F2, kVK_F3, kVK_F4, kVK_F5, kVK_F6, kVK_F7, kVK_F8, kVK_F9, kVK_F10,
                                   kVK_F11, kVK_F12, kVK_F13, kVK_F14, kVK_F15, kVK_F16, kVK_F17, kVK_F18, kVK_F19, kVK_F20};
    for (NSUInteger i = 0; i < sizeof(functionKeys) / sizeof(functionKeys[0]); i++) {
        if (code == functionKeys[i]) return [NSString stringWithFormat:@"F%lu", (unsigned long)i + 1];
    }
    NSDictionary *specialKeys = @{@(kVK_Space): @"空格", @(kVK_Tab): @"Tab", @(kVK_Return): @"Return", @(kVK_ANSI_KeypadEnter): @"小键盘 Enter", @(kVK_Escape): @"Esc",
                                  @(kVK_Delete): @"⌫", @(kVK_ForwardDelete): @"⌦", @(kVK_LeftArrow): @"←", @(kVK_RightArrow): @"→", @(kVK_UpArrow): @"↑", @(kVK_DownArrow): @"↓",
                                  @(kVK_Home): @"Home", @(kVK_End): @"End", @(kVK_PageUp): @"Page Up", @(kVK_PageDown): @"Page Down", @(kVK_ANSI_KeypadClear): @"Clear"};
    NSString *name = specialKeys[@(code)];
    if (name) return name;

    TISInputSourceRef source = TISCopyCurrentASCIICapableKeyboardLayoutInputSource();
    CFDataRef data = source ? TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) : NULL;
    if (data) {
        UInt32 deadKey = 0;
        UniChar chars[8];
        UniCharCount count = 0;
        OSStatus status = UCKeyTranslate((const UCKeyboardLayout *)CFDataGetBytePtr(data), code, kUCKeyActionDisplay, 0, LMGetKbdType(), kUCKeyTranslateNoDeadKeysMask, &deadKey, 8, &count, chars);
        if (status == noErr && count && chars[0] > ' ') name = [NSString stringWithCharacters:chars length:count].uppercaseString;
    }
    if (source) CFRelease(source);
    return name ?: [NSString stringWithFormat:@"键码 %u", code];
}

@interface MNShortcutRecorder : NSButton
@property(nonatomic, copy) NSDictionary *shortcut;
@property(nonatomic, weak) NSButton *saveButton;
@property(nonatomic, readonly) BOOL recording;
- (void)finishRecording;
@end

@implementation MNShortcutRecorder {
    id _keyMonitor;
}

- (BOOL)acceptsFirstResponder {
    return YES;
}

- (BOOL)recording {
    return _keyMonitor != nil;
}

- (void)finishRecording {
    if (_keyMonitor) [NSEvent removeMonitor:_keyMonitor];
    _keyMonitor = nil;
    [NSNotificationCenter.defaultCenter removeObserver:self name:NSWindowDidResignKeyNotification object:self.window];
    NSString *value = self.shortcut ? [MNModifierSymbols([self.shortcut[@"modifiers"] unsignedIntValue]) stringByAppendingString:MNKeyName([self.shortcut[@"key"] unsignedShortValue])] : nil;
    self.title = value ?: @"点击录制快捷键";
    self.accessibilityValue = value ?: @"未设置";
    self.contentTintColor = nil;
    self.saveButton.enabled = self.shortcut != nil;
}

- (void)windowResignedKey:(NSNotification *)notification {
    (void)notification;
    [self finishRecording];
}

- (BOOL)resignFirstResponder {
    if (self.recording) [self finishRecording];
    return [super resignFirstResponder];
}

- (void)toggleRecording:(id)sender {
    (void)sender;
    if (self.recording) {
        [self finishRecording];
        return;
    }
    if (![self.window makeFirstResponder:self]) return;
    self.title = @"请按下快捷键…";
    self.accessibilityValue = self.title;
    self.contentTintColor = NSColor.controlAccentColor;
    self.saveButton.enabled = NO;
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(windowResignedKey:) name:NSWindowDidResignKeyNotification object:self.window];
    __weak typeof(self) weakSelf = self;
    _keyMonitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskKeyDown | NSEventMaskFlagsChanged handler:^NSEvent *(NSEvent *event) {
        MNShortcutRecorder *recorder = weakSelf;
        if (!recorder || event.window != recorder.window || recorder.window.firstResponder != recorder) return event;
        UInt32 modifiers = MNShortcutModifiers(event.modifierFlags);
        if (event.type == NSEventTypeFlagsChanged) {
            recorder.title = modifiers ? [MNModifierSymbols(modifiers) stringByAppendingString:@" …"] : @"请按下快捷键…";
        } else if (!event.isARepeat) {
            if (event.keyCode != kVK_Escape || modifiers) recorder.shortcut = @{@"key": @(event.keyCode), @"modifiers": @(modifiers)};
            [recorder finishRecording];
        }
        return nil;
    }];
    if (!_keyMonitor) [self finishRecording];
}

@end

@implementation MNGlobalShortcut {
    __weak MNShortcutRecorder *_recorder;
    EventHandlerRef _eventHandler;
    EventHotKeyRef _hotKey;
    UInt32 _registeredKey;
    UInt32 _registeredModifiers;
    UInt32 _registrationID;
    BOOL _hotKeyDown;
    void (^_toggleHandler)(void);
}

static OSStatus MNHandleHotKey(EventHandlerCallRef next, EventRef event, void *context) {
    (void)next;
    MNGlobalShortcut *shortcut = (__bridge MNGlobalShortcut *)context;
    EventHotKeyID identifier;
    if (GetEventParameter(event, kEventParamDirectObject, typeEventHotKeyID, NULL, sizeof(identifier), NULL, &identifier) != noErr) return eventNotHandledErr;
    if (identifier.signature != MNShortcutSignature || identifier.id != shortcut->_registrationID || !shortcut->_hotKey) return eventNotHandledErr;
    if (GetEventKind(event) == kEventHotKeyReleased) {
        shortcut->_hotKeyDown = NO;
        return noErr;
    }
    if (shortcut->_hotKeyDown) return noErr;
    shortcut->_hotKeyDown = YES;
    MNShortcutRecorder *recorder = shortcut->_recorder;
    if (recorder.recording && recorder.window.keyWindow) {
        recorder.shortcut = @{@"key": @(shortcut->_registeredKey), @"modifiers": @(shortcut->_registeredModifiers)};
        [recorder finishRecording];
    } else if (!NSApp.modalWindow) {
        shortcut->_toggleHandler();
    }
    return noErr;
}

- (instancetype)initWithToggleHandler:(void (^)(void))toggleHandler {
    self = [super init];
    if (self) {
        _toggleHandler = [toggleHandler copy];
        EventTypeSpec types[] = {{kEventClassKeyboard, kEventHotKeyPressed}, {kEventClassKeyboard, kEventHotKeyReleased}};
        InstallEventHandler(GetApplicationEventTarget(), MNHandleHotKey, GetEventTypeCount(types), types, (__bridge void *)self, &_eventHandler);
        NSDictionary *saved = [NSUserDefaults.standardUserDefaults dictionaryForKey:MNShortcutDefaultsKey];
        if ([saved[@"key"] isKindOfClass:NSNumber.class] && [saved[@"modifiers"] isKindOfClass:NSNumber.class]) {
            [self registerKey:[saved[@"key"] unsignedIntValue] modifiers:[saved[@"modifiers"] unsignedIntValue]];
        }
    }
    return self;
}

- (void)dealloc {
    if (_hotKey) UnregisterEventHotKey(_hotKey);
    if (_eventHandler) RemoveEventHandler(_eventHandler);
}

- (OSStatus)registerKey:(UInt32)key modifiers:(UInt32)modifiers {
    if (!_eventHandler) return eventNotHandledErr;
    if (_hotKey && _registeredKey == key && _registeredModifiers == modifiers) return noErr;
    EventHotKeyRef newKey = NULL;
    EventHotKeyID identifier = {MNShortcutSignature, _registrationID + 1};
    OSStatus result = RegisterEventHotKey(key, modifiers, identifier, GetApplicationEventTarget(), kEventHotKeyExclusive, &newKey);
    if (result == noErr) {
        if (_hotKey) UnregisterEventHotKey(_hotKey);
        _hotKey = newKey;
        _registeredKey = key;
        _registeredModifiers = modifiers;
        _registrationID = identifier.id;
        _hotKeyDown = NO;
    }
    return result;
}

- (void)showSettings {
    NSDictionary *saved = [NSUserDefaults.standardUserDefaults dictionaryForKey:MNShortcutDefaultsKey];
    NSAlert *alert = [NSAlert new];
    alert.messageText = @"显示或收起便笺的快捷键";
    alert.informativeText = saved && !_hotKey ? @"上次的快捷键已不可用，点击录制框重新设置。" : @"点击录制框，再按下一个键或组合键。";

    MNShortcutRecorder *recorder = [[MNShortcutRecorder alloc] initWithFrame:NSMakeRect(0, 0, 250, 32)];
    recorder.bezelStyle = NSBezelStyleRounded;
    recorder.controlSize = NSControlSizeLarge;
    recorder.image = [NSImage imageWithSystemSymbolName:@"keyboard" accessibilityDescription:nil];
    recorder.imagePosition = NSImageLeading;
    recorder.target = recorder;
    recorder.action = @selector(toggleRecording:);
    recorder.accessibilityLabel = @"录制显示或收起便笺的快捷键";
    recorder.toolTip = @"点击后按下快捷键，Esc 取消录制";
    recorder.shortcut = saved;
    recorder.saveButton = [alert addButtonWithTitle:@"保存"];
    [recorder finishRecording];
    alert.accessoryView = recorder;
    _recorder = recorder;
    [alert addButtonWithTitle:@"取消"];
    if (saved) [alert addButtonWithTitle:@"停用快捷键"];

    while (YES) {
        NSModalResponse response = [alert runModal];
        [recorder finishRecording];
        if (response == NSAlertThirdButtonReturn) {
            if (_hotKey) UnregisterEventHotKey(_hotKey);
            _hotKey = NULL;
            [NSUserDefaults.standardUserDefaults removeObjectForKey:MNShortcutDefaultsKey];
        }
        if (response != NSAlertFirstButtonReturn) return;
        if (!recorder.shortcut) continue;
        UInt32 code = [recorder.shortcut[@"key"] unsignedIntValue];
        UInt32 flags = [recorder.shortcut[@"modifiers"] unsignedIntValue];
        OSStatus result = [self registerKey:code modifiers:flags];
        if (result == noErr) {
            [NSUserDefaults.standardUserDefaults setObject:recorder.shortcut forKey:MNShortcutDefaultsKey];
            return;
        }
        alert.informativeText = result == eventHotKeyExistsErr ? @"这个快捷键已被占用，请重新录制。" : @"macOS 无法注册这个快捷键，请重新录制。";
    }
}

@end
