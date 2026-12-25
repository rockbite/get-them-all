#import "RockbiteHelpshift.h"
@import Capacitor;
@import HelpshiftX;

static BOOL installed;

void InstallGameHelpshift(void) {
    NSDictionary *config = [[CAPInstanceDescriptor alloc] initAsDefault].pluginConfigurations[@"RockbiteHelpshift"];
    NSString *platform = config[@"iosPlatformId"], *domain = config[@"domain"];
    if (!platform.length || !domain.length) return;
    // SDK X raises an Objective-C exception for invalid credentials. Swift cannot catch it.
    @try {
        [Helpshift installWithPlatformId:platform domain:domain config:@{}];
        installed = YES;
    } @catch (NSException *exception) {
        NSLog(@"Helpshift installation failed. Using email support.");
    }
}

@interface RockbiteHelpshiftPlugin : CAPPlugin <HelpshiftDelegate>
@end

@implementation RockbiteHelpshiftPlugin
- (void)load {
    if (installed) Helpshift.sharedInstance.delegate = self;
}

- (void)login:(CAPPluginCall *)call {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!installed || ![Helpshift loginUser:call.options]) {
            [call unavailable];
            return;
        }
        [call resolve];
    });
}

- (void)logout:(CAPPluginCall *)call {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (installed) [Helpshift logout];
        [call resolve];
    });
}

- (void)setLanguage:(CAPPluginCall *)call {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (installed) [Helpshift setLanguage:call.options[@"language"]];
        [call resolve];
    });
}

- (void)requestUnreadCount:(CAPPluginCall *)call {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (installed) [Helpshift requestUnreadMessageCount:YES];
        [call resolve];
    });
}

- (void)open:(CAPPluginCall *)call {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!installed) { [call unavailable]; return; }
        NSDictionary *config = call.options[@"config"];
        NSString *destination = call.options[@"destination"];
        if ([destination isEqualToString:@"chat"]) [Helpshift showConversationWithConfig:config];
        else if ([destination isEqualToString:@"article"]) [Helpshift showSingleFAQ:call.options[@"faqId"] withConfig:config];
        else [Helpshift showFAQsWithConfig:config];
        [call resolve];
    });
}

- (void)handleHelpshiftEvent:(NSString *)eventName withData:(NSDictionary *)data {
    if ([eventName isEqualToString:HelpshiftEventNameReceivedUnreadMessageCount]) {
        [self notifyListeners:@"unread" data:@{@"count": data[HelpshiftEventDataUnreadMessageCount] ?: @0}];
    } else if ([eventName isEqualToString:HelpshiftEventNameSessionEnded]) {
        [Helpshift requestUnreadMessageCount:YES];
    }
}

- (void)authenticationFailedForUserWithReason:(HelpshiftAuthenticationFailureReason)reason {
    [self notifyListeners:@"authenticationFailed" data:@{}];
}
@end
