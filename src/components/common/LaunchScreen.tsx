/**
 * LaunchScreen Component
 *
 * What shows while the app works out where to go on open (restoring the saved sign-in).
 * It matches the native splash screen (Zoop on white, at the same size and position), so
 * the hand-over from the splash is seamless, and adds the name and a spinner below.
 */

import { AppText } from "@/components/ui/AppText";
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { ActivityIndicator, Image, StyleSheet, View } from "react-native";

// The splash image's width in app.json (expo-splash-screen `imageWidth`).
const SPLASH_IMAGE_SIZE = 160;

export function LaunchScreen() {
  const styles = useStyles();
  const Colors = usePalette();
  return (
    <View style={styles.container} accessibilityLabel="Zoop is starting">
      <Image
        source={require("../../../assets/images/splash-icon.png")}
        style={styles.image}
        accessibilityIgnoresInvertColors
      />
      <View style={styles.below}>
        <AppText variant="title2">Zoop</AppText>
        <ActivityIndicator color={Colors.systemGray} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.systemBackground,
    alignItems: "center",
    justifyContent: "center",
  },
  image: {
    width: SPLASH_IMAGE_SIZE,
    height: SPLASH_IMAGE_SIZE,
  },
  // Below the image without moving it from the centre, where the splash put it.
  below: {
    position: "absolute",
    top: "50%",
    marginTop: SPLASH_IMAGE_SIZE / 2 + 24,
    alignItems: "center",
    gap: 16,
  },
}));

export default LaunchScreen;
