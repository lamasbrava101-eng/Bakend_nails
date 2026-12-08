import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { AgendaDay } from '@/features/agenda/AgendaDay';

/** Citas de un día de la agenda (se abre al tocar un día del calendario). */
export default function AgendaDayScreen() {
  const { date } = useLocalSearchParams<{ date: string }>();
  return <AgendaDay date={String(date ?? '')} />;
}