import { Stack } from 'expo-router';

export default function RootLayout() {
  return (
    <Stack
      id="root"
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: '#0C0D10' },
      }}
    />
  );
}
