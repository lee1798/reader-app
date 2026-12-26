# Adds the file-access permissions and the widget to the generated AndroidManifest.xml.
import sys

path = sys.argv[1]
text = open(path).read()
wanted = """    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="29" />
    <uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />
"""
assert '<application' in text and '</manifest>' in text
text = text.replace('</manifest>', wanted + '</manifest>')
text = text.replace('<application', '<application\n        android:requestLegacyExternalStorage="true"', 1)
widget = """    <receiver android:name=".LibooWidget" android:exported="true" android:label="Liboo">
            <intent-filter><action android:name="android.appwidget.action.APPWIDGET_UPDATE" /></intent-filter>
            <meta-data android:name="android.appwidget.provider" android:resource="@xml/liboo_widget_info" />
        </receiver>
    </application>"""
assert '</application>' in text
text = text.replace('</application>', widget)
open(path, 'w').write(text)
