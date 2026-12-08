import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { IconLabel } from '@/components/icons/IconLabel';
import type { AppointmentRecord } from '@/features/booking/types';
import { AREA_LABELS } from '@/features/catalog/types';
import { DesignReadOnly, designPhotoCount } from '@/features/design/DesignItemSection';
import { formatMoney } from '@/lib/format';
import { spacing } from '@/theme/theme';
import { endRangeOf, formatDateLine, formatShift, statusColors, statusLabel, timeOf } from './format';
import { apptServices } from './timeline';
import { agendaStyles as styles } from './styles';
import type { AgendaActions } from './useAgenda';

type Props = {
  appt: AppointmentRecord;
  actions: AgendaActions;
  lengthLabelMap: Map<string, string>;
  effectNameMap: Map<string, string>;
  /** Tarjeta del día: resumen (hora, clienta, servicios, fotos) que se abre al tocarla. */
  collapsible?: boolean;
  open?: boolean;
  onToggle?: () => void;
  focused?: boolean;
};

/** Tarjeta de cita de la agenda del staff, con todas sus acciones según el estado. */
export function AppointmentCard({ appt, actions, lengthLabelMap, effectNameMap, collapsible = false, open = true, onToggle, focused }: Props) {
  const isOpen = !collapsible || open;
  const sc = statusColors(appt.status);
  const photos = designPhotoCount(appt);
  const lengthLabel = lengthLabelMap.get(appt.length) || appt.length;
  const addonNames = (appt.effectIds || []).map((id) => effectNameMap.get(id)).filter(Boolean) as string[];
  const hasItems = (appt.items?.length ?? 0) > 0;
  const addonsText =
    addonNames.length > 0 ? addonNames.join(', ') : appt.effectIds?.length ? `${appt.effectIds.length} adicional(es)` : 'Sin adicionales';

  const badge = (
    <View style={[styles.statusBadge, { backgroundColor: sc.bg, borderColor: sc.border }]}>
      <Text style={[styles.statusBadgeText, { color: sc.text }]}>{statusLabel(appt.status)}</Text>
    </View>
  );

  return (
    <View style={[styles.apptCard, focused && styles.apptCardFocus]}>
      {collapsible ? (
        <>
          <Pressable
            onPress={onToggle}
            accessibilityRole="button"
            accessibilityState={{ expanded: isOpen }}
            accessibilityHint={isOpen ? 'Oculta el detalle de la cita' : 'Muestra el detalle de la cita'}
            style={({ pressed }) => [styles.apptHeader, pressed && { opacity: 0.7 }]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.apptTime}>{formatShift(appt)}</Text>
              <Text style={styles.clientName}>{appt.clientName || 'Clienta'}</Text>
              <Text style={styles.clientMeta}>{apptServices(appt)}</Text>
              {photos > 0 && (
                <IconLabel icon="camera" size={14} style={{ marginTop: 2 }} textStyle={styles.designBadge}>
                  {photos}
                </IconLabel>
              )}
            </View>
            <View style={{ alignItems: 'flex-end', gap: spacing.sm }}>
              {badge}
              <Text style={styles.toggleText}>{isOpen ? 'Ocultar' : 'Ver detalle'}</Text>
            </View>
          </Pressable>
          {isOpen && (
            <Text style={styles.clientMeta}>
              {appt.clientPhone || '-'} · {appt.clientEmail || '-'}
            </Text>
          )}
        </>
      ) : (
        <View style={styles.apptHeader}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.clientName}>{appt.clientName || 'Clienta'}</Text>
            <Text style={styles.clientMeta}>
              {appt.clientPhone || '-'} · {appt.clientEmail || '-'}
            </Text>
            {photos > 0 && (
              <IconLabel icon="camera" size={14} style={{ marginTop: 2 }} textStyle={styles.designBadge}>
                {photos} {photos === 1 ? 'foto' : 'fotos'} de diseño
              </IconLabel>
            )}
          </View>
          {badge}
        </View>
      )}

      {isOpen && (
        <>
          <View style={styles.infoGrid}>
            <Info label={hasItems ? 'Servicios' : 'Servicio'} value={apptServices(appt)} />
            <Info label="Fecha" value={formatDateLine(appt)} />
            <Info label="Inicio" value={timeOf(appt.startAt)} />
            <Info label="Fin aproximado" value={endRangeOf(appt)} />
            <Info label="Reservado hasta" value={timeOf(appt.endAt)} />
            {hasItems ? (
              appt.items!.map((item, idx) => (
                <View key={`${item.serviceId}-${idx}`}>
                  <Info
                    label={`· ${item.serviceName} (${AREA_LABELS[item.area] ?? item.area})`}
                    value={[
                      item.length ? lengthLabelMap.get(item.length) || item.length : null,
                      ...(item.effectIds || []).map((id) => effectNameMap.get(id)).filter(Boolean),
                      item.includeRemoval ? 'con retiro' : null,
                      formatMoney(item.price),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  />
                  {/* Fase 4.5: diseño de la clienta para ESTE servicio (toca una foto para verla en grande) */}
                  <DesignReadOnly item={item} size={56} />
                </View>
              ))
            ) : (
              <>
                <Info label="Largo" value={lengthLabel} />
                <Info label="Adicionales" value={addonsText} />
                <Info label="Retiro" value={appt.includeRemoval ? 'Con retiro' : 'Sin retiro'} />
              </>
            )}
            <Info label="Total" value={formatMoney(appt.priceTotal)} />
          </View>

          {appt.status === 'COMPLETED' && (
            <View style={styles.workBox}>
              <Text style={styles.workTitle}>Trabajo realizado</Text>
              <Text style={styles.workText}>Turno atendido: {appt.attendedShift || formatShift(appt)}</Text>
              <Text style={styles.workText}>Detalle: {appt.workNotes?.trim() || 'Sin notas registradas.'}</Text>
            </View>
          )}

          {appt.status === 'PENDING_PAYMENT' &&
            (appt.voucherUrl ? (
              <View style={styles.cardActions}>
                <Text style={styles.pendingNote}>Comprobante recibido: revisa que el depósito llegó a la cuenta del estudio.</Text>
                <Button title="Ver comprobante" variant="secondary" onPress={() => actions.openVoucher(appt)} />
                <Button title="Aprobar anticipo" onPress={() => actions.confirmReview(appt, 'approve')} disabled={actions.reviewPending} />
                <Button title="Rechazar" variant="ghost" onPress={() => actions.confirmReview(appt, 'reject')} disabled={actions.reviewPending} />
              </View>
            ) : (
              <Text style={styles.pendingNote}>Esperando que la clienta suba el comprobante de anticipo.</Text>
            ))}

          {appt.status === 'CONFIRMED' && (
            <View style={styles.cardActions}>
              <Button
                title="Recordar por WhatsApp"
                icon="whatsapp"
                variant="secondary"
                onPress={() => void actions.openWhatsAppReminder(appt)}
              />
              <Button title="Registrar trabajo realizado" onPress={() => actions.openComplete(appt)} />
            </View>
          )}
        </>
      )}
    </View>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoItem}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}
