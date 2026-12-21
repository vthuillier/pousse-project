package org.pousse.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.provider.CalendarContract;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * « Ajouter à mon agenda » : ouvre l'écran de création d'événement de l'agenda du téléphone, pré-rempli.
 * Aucune autorisation d'accès à l'agenda : c'est la personne qui choisit l'agenda et qui valide.
 * Doc : https://developer.android.com/identity/providers/calendar-provider#intent-insert
 */
@CapacitorPlugin(name = "Agenda")
public class AgendaPlugin extends Plugin {

    @PluginMethod
    public void add(PluginCall call) {
        String title = call.getString("title");
        Long begin = call.getLong("begin");
        Long end = call.getLong("end");
        if (title == null || begin == null || end == null) {
            call.reject("Titre et horaires requis");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_INSERT)
            .setData(CalendarContract.Events.CONTENT_URI)
            .putExtra(CalendarContract.Events.TITLE, title)
            .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, begin.longValue())
            .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, end.longValue());
        String place = call.getString("place");
        if (place != null && !place.isEmpty()) intent.putExtra(CalendarContract.Events.EVENT_LOCATION, place);
        String notes = call.getString("notes");
        if (notes != null && !notes.isEmpty()) intent.putExtra(CalendarContract.Events.DESCRIPTION, notes);
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Aucune application d'agenda sur ce téléphone", "NO_CALENDAR");
        }
    }
}
