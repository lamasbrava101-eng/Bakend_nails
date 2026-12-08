import React from 'react';
import type { IconName } from '@/components/icons/GoldIcon';
import { LengthsEditor } from '@/features/catalog/CatalogExtrasEditor';
import { ServicesSection } from './ServicesSection';
import { EffectsSection } from './EffectsSection';
import { BlockedSection, HoursSection, LocationSection, PaymentSection, TextsSection, WebShiftsSection } from './ConfigSections';
import { TeamSection } from '@/features/team/TeamSection';

export interface ManageSection {
  key: string;
  title: string;
  description: string;
  icon: IconName;
  Component: React.ComponentType;
}

/** Menú de Gestión, en orden. Cada tarjeta abre (manicurist)/manage/[section]. */
export const MANAGE_SECTIONS: ManageSection[] = [
  {
    key: 'services',
    title: 'Servicios',
    description: 'Crear servicios y editar foto, nombre, precio, zona y duración, o desactivarlos.',
    icon: 'hand',
    Component: ServicesSection,
  },
  {
    key: 'effects',
    title: 'Efectos y adicionales',
    description: 'Crear efectos o retiros y editar su precio o desactivarlos.',
    icon: 'sparkles',
    Component: EffectsSection,
  },
  {
    key: 'lengths',
    title: 'Largos de uña',
    description: 'Precio que se suma según el largo que elige la clienta.',
    icon: 'ruler',
    Component: LengthsEditor,
  },
  {
    key: 'hours',
    title: 'Horario de atención',
    description: 'Horas por día, intervalo, limpieza entre citas y plazo de pago.',
    icon: 'clock',
    Component: HoursSection,
  },
  {
    key: 'blocked',
    title: 'Días y turnos bloqueados',
    description: 'Fechas sin atención y turnos que no se pueden reservar un día.',
    icon: 'calendarX',
    Component: BlockedSection,
  },
  {
    key: 'payment',
    title: 'Cuentas bancarias y anticipo',
    description: 'Monto del anticipo, datos del titular, instrucciones y cuentas.',
    icon: 'landmark',
    Component: PaymentSection,
  },
  {
    key: 'web-shifts',
    title: 'Turnos de la reserva web',
    description: 'Turnos fijos que usa la página web para reservar.',
    icon: 'globe',
    Component: WebShiftsSection,
  },
  {
    key: 'location',
    title: 'Ubicación del estudio',
    description: 'Dirección privada, referencia y mapa (solo con cita confirmada).',
    icon: 'mapPin',
    Component: LocationSection,
  },
  {
    key: 'texts',
    title: 'Textos de la app',
    description: 'Nombre, bienvenida, avisos, contacto y WhatsApp de recordatorios.',
    icon: 'text',
    Component: TextsSection,
  },
  {
    key: 'team',
    title: 'Equipo',
    description: 'Manicuristas con cuenta y crear la cuenta de una nueva.',
    icon: 'users',
    Component: TeamSection,
  },
];

export function findManageSection(key: string | undefined): ManageSection | undefined {
  return MANAGE_SECTIONS.find((s) => s.key === key);
}
