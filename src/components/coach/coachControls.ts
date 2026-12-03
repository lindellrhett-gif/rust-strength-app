import { Alert } from 'react-native';

/**
 * The coach's two privacy controls, asked the same way wherever they are
 * offered: on the coach screen, and in Privacy & legal, where they stay for
 * someone whose Pro has ended (the coach screen then shows the paywall).
 */
export function confirmDeleteCoachChat(onDelete: () => void): void {
  Alert.alert('Delete your chat with the coach?', 'This can’t be undone.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: onDelete },
  ]);
}

export function confirmTurnOffCoach(onTurnOff: () => void): void {
  Alert.alert(
    'Turn off the coach?',
    'Your chat, workout notes and check-ins are deleted, and nothing more is sent to the AI. You can turn it on again later.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Turn off', style: 'destructive', onPress: onTurnOff },
    ],
  );
}
