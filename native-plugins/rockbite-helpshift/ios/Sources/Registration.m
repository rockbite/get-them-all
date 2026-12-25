#import <Capacitor/Capacitor.h>

CAP_PLUGIN(RockbiteHelpshiftPlugin, "RockbiteHelpshift",
    CAP_PLUGIN_METHOD(login, CAPPluginReturnPromise);
    CAP_PLUGIN_METHOD(logout, CAPPluginReturnPromise);
    CAP_PLUGIN_METHOD(setLanguage, CAPPluginReturnPromise);
    CAP_PLUGIN_METHOD(open, CAPPluginReturnPromise);
    CAP_PLUGIN_METHOD(requestUnreadCount, CAPPluginReturnPromise);
)
