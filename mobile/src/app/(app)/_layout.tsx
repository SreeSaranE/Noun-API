import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  BackHandler,
  Easing,
  PanResponder,
  View,
  useWindowDimensions,
} from "react-native";
import { Stack, usePathname, useRouter } from "expo-router";

export const unstable_settings = {
  anchor: "(tabs)",
};
import { TopBar } from "../../components/layout/TopBar";
import { Sidebar } from "../../components/sidebar/Sidebar";
import { SidebarProvider, useSidebar } from "../../context/SidebarContext";
import { TopBarProvider, useTopBarState } from "../../context/TopBarContext";
import { useReduceMotion } from "../../hooks/useReduceMotion";
import { useTheme } from "../../theme/ThemeContext";

function AppShell() {
  const { colors } = useTheme();
  const { visible, openSidebar, closeSidebar } = useSidebar();
  const { showBack } = useTopBarState();
  const pathname = usePathname();
  const router = useRouter();
  const canSwipeOpen = !visible && !showBack;
  const { width: windowWidth } = useWindowDimensions();
  const drawerWidth = Math.min(300, windowWidth * 0.82);

  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (visibleRef.current) {
        return false;
      }

      const currentPath = pathnameRef.current;
      const isDashboard = currentPath === "/" || currentPath === "/index";
      if (isDashboard) {
        return false;
      }

      if (router.canGoBack()) {
        return false;
      }

      router.replace("/");
      return true;
    });

    return () => sub?.remove?.();
  }, [router]);

  const progress = useRef(new Animated.Value(0)).current;
  const [dragging, setDragging] = useState(false);
  const reduceMotion = useReduceMotion();

  const openPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponderCapture: (_, gs) =>
          canSwipeOpen &&
          gs.x0 <= 28 &&
          gs.dx > 16 &&
          Math.abs(gs.dx) > Math.abs(gs.dy) * 2.0,
        onPanResponderGrant: () => {
          setDragging(true);
          progress.setValue(0);
        },
        onPanResponderMove: (_, gs) => {
          if (drawerWidth > 0) {
            progress.setValue(Math.max(0, Math.min(1, gs.dx / drawerWidth)));
          }
        },
        onPanResponderRelease: (_, gs) => {
          if (gs.dx > drawerWidth * 0.28 || gs.vx > 0.45) {
            setDragging(false);
            openSidebar();
          } else {
            Animated.timing(progress, {
              toValue: 0,
              duration: reduceMotion ? 0 : 180,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }).start(() => setDragging(false));
          }
        },
        onPanResponderTerminate: () => {
          Animated.timing(progress, {
            toValue: 0,
            duration: reduceMotion ? 0 : 180,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start(() => setDragging(false));
        },
      }),
    [canSwipeOpen, drawerWidth, progress, openSidebar, reduceMotion]
  );

  return (
    <View
      style={{ flex: 1, backgroundColor: colors.background }}
      {...(canSwipeOpen ? openPanResponder.panHandlers : {})}
    >
      <TopBar />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      />
      <Sidebar
        visible={visible}
        dragging={dragging}
        progress={progress}
        width={drawerWidth}
        onClose={closeSidebar}
      />
    </View>
  );
}

export default function AppLayout() {
  return (
    <SidebarProvider>
      <TopBarProvider>
        <AppShell />
      </TopBarProvider>
    </SidebarProvider>
  );
}
