package com.gayan.liboo;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;

// The "Continue reading" home screen widget.
public class LibooWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        manager.updateAppWidget(ids, build(context));
    }

    static void save(Context context, String title, int percent) {
        context.getSharedPreferences("widget", Context.MODE_PRIVATE).edit()
                .putString("title", title).putInt("percent", percent).apply();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        manager.updateAppWidget(new ComponentName(context, LibooWidget.class), build(context));
    }

    private static RemoteViews build(Context context) {
        SharedPreferences saved = context.getSharedPreferences("widget", Context.MODE_PRIVATE);
        int percent = saved.getInt("percent", 0);
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.liboo_widget);
        views.setTextViewText(R.id.liboo_widget_title, saved.getString("title", "Open a book in Liboo"));
        views.setTextViewText(R.id.liboo_widget_detail, percent + "%");
        views.setProgressBar(R.id.liboo_widget_bar, 100, percent, false);
        Intent open = new Intent(context, MainActivity.class).putExtra("openBook", true);
        views.setOnClickPendingIntent(R.id.liboo_widget_root,
                PendingIntent.getActivity(context, 1, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        return views;
    }
}
