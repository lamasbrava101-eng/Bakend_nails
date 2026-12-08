import { useLocalSearchParams } from 'expo-router';
import { ManageSectionScreen } from '@/features/manage/ManageScreens';

/** Una sección de Gestión (servicios, horario, cuentas…), con el botón atrás «Gestión». */
export default function ManageSectionRoute() {
  const { section } = useLocalSearchParams<{ section: string }>();
  return <ManageSectionScreen sectionKey={section} />;
}
