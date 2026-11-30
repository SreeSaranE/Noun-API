import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  PanResponder,
  View,
  useWindowDimensions,
} from "react-native";
import { Stack } from "expo-router";
import { TopBar } from "../../components/layout/TopBar";
import { Sidebar } from "../../components/sidebar/Sidebar";
import { SidebarProvider, useSidebar } from "../../context/SidebarContext";
import { TopBarProvider, useTopBarState } from "../../context/TopBarContext";
import { useTheme } from "../../theme/ThemeContext";

function AppShell() {
  const { colors } = useTheme();
  const { visible, openSidebar, closeSidebar } = useSidebar();
  const { showBack } = useTopBarState();
  const canSwipeOpen = !visible && !showBack;
  const { width: windowWidth } = useWindowDimensions();
  const drawerWidth = Math.min(300, windowWidth * 0.82);

  const progress = useRef(new Animated.Value(0)).current;
  const [dragging, setDragging] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let isMounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (isMounted) setReduceMotion(enabled);
      })
      .catch(() => {});

    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled: boolean) => {
      setReduceMotion(enabled);
    });

    return () => {
      isMounted = false;
      sub?.remove?.();
    };
  }, []);

  const openPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponderCapture: (_, gs) =>
          canSwipeOpen && gs.dx > 16 && Math.abs(gs.dx) > Math.abs(gs.dy) * 2.0,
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
      style={{ flex: 1, backgroundColor: colors.grouped }}
      {...(canSwipeOpen ? openPanResponder.panHandlers : {})}
    >
      <TopBar />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.grouped },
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
