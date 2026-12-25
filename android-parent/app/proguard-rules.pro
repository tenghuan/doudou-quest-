# ProGuard rules for Doudou Parent shell
-keepattributes JavascriptInterface
-keepclassmembers class com.doudou.parent.ParentJsBridge {
    @android.webkit.JavascriptInterface <methods>;
}
