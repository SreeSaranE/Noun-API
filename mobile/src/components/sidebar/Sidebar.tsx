import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Easing,
  Image,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { usePathname, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTheme } from "../../theme/ThemeContext";
import { spacing, type } from "../../theme/tokens";
import { SidebarRow } from "./SidebarRows";

export interface NavItem {
  label: string;
  href: "/" | "/applications" | "/providers" | "/models" | "/analytics" | "/logs" | "/routing" | "/settings" | "/docs";
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
}

export const SIDEBAR_NAV_ITEMS: NavItem[] = [
  { label: "Overview", href: "/", icon: "stats-chart-outline", activeIcon: "stats-chart" },
  { label: "Applications", href: "/applications", icon: "apps-outline", activeIcon: "apps" },
  { label: "Providers", href: "/providers", icon: "server-outline", activeIcon: "server" },
  { label: "Models", href: "/models", icon: "cube-outline", activeIcon: "cube" },
  { label: "Analytics", href: "/analytics", icon: "bar-chart-outline", activeIcon: "bar-chart" },
  { label: "Logs", href: "/logs", icon: "list-outline", activeIcon: "list" },
  { label: "Routing", href: "/routing", icon: "git-branch-outline", activeIcon: "git-branch" },
  { label: "Settings", href: "/settings", icon: "settings-outline", activeIcon: "settings" },
  { label: "Docs", href: "/docs", icon: "document-text-outline", activeIcon: "document-text" },
];

export interface SidebarProps {
  visible: boolean;
  dragging?: boolean;
  progress?: Animated.Value;
  width?: number;
  onClose: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  visible,
  dragging = false,
  progress: externalProgress,
  width: externalWidth,
  onClose,
}) => {
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();
  const { width: windowWidth } = useWindowDimensions();
  const width = externalWidth ?? Math.min(300, windowWidth * 0.82);

  const [mounted, setMounted] = useState(visible);
  if ((visible || dragging) && !mounted) {
    setMounted(true);
  }

  const [internalProgress] = useState(() => new Animated.Value(visible ? 1 : 0));
  const progress = externalProgress ?? internalProgress;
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

  const prevVisibleRef = useRef(false);
  useEffect(() => {
    const was = prevVisibleRef.current;
    prevVisibleRef.current = visible;

    if (visible) {
      Animated.timing(progress, {
        toValue: 1,
        duration: reduceMotion ? 0 : 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else if (was) {
      Animated.timing(progress, {
        toValue: 0,
        duration: reduceMotion ? 0 : 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setMounted(false);
        }
      });
    }
  }, [visible, reduceMotion, progress]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub?.remove?.();
  }, [visible, onClose]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gs) =>
          gs.dx < -10 && Math.abs(gs.dx) > Math.abs(gs.dy) * 1.5,
        onMoveShouldSetPanResponderCapture: (_, gs) =>
          gs.dx < -10 && Math.abs(gs.dx) > Math.abs(gs.dy) * 1.5,
        onPanResponderMove: (_, gs) => {
          if (width > 0) {
            progress.setValue(Math.max(0, Math.min(1, 1 + gs.dx / width)));
          }
        },
        onPanResponderRelease: (_, gs) => {
          if (gs.dx < -width * 0.3 || gs.vx < -0.5) {
            onClose();
          } else {
            Animated.timing(progress, {
              toValue: 1,
              duration: reduceMotion ? 0 : 180,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.timing(progress, {
            toValue: 1,
            duration: reduceMotion ? 0 : 180,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start();
        },
      }),
    [width, progress, reduceMotion, onClose]
  );

  if (!visible && !mounted && !dragging) {
    return null;
  }

  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-width, 0],
  });

  const backdropOpacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 0.4],
  });

  function isRouteActive(href: NavItem["href"]): boolean {
    if (href === "/") {
      return pathname === "/" || pathname === "/index";
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  function handleNavigate(href: NavItem["href"]) {
    onClose();
    if (!isRouteActive(href)) {
      router.replace(href);
    }
  }

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdropOpacity }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close menu"
        />
      </Animated.View>

      <Animated.View
        style={[
          styles.drawer,
          {
            width,
            backgroundColor: colors.background,
            borderRightColor: colors.separator,
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
            paddingLeft: insets.left,
            transform: [{ translateX }],
          },
          scheme === "light" && styles.drawerShadow,
        ]}
        accessibilityViewIsModal={true}
        {...panResponder.panHandlers}
      >
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <Image source={require("../../../assets/icon.png")} style={styles.logo} />
            <Text style={[type.headline, { color: colors.text }]}>Noun API</Text>
          </View>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close sidebar"
            hitSlop={6}
            style={({ pressed }) => [styles.closeBtn, { opacity: pressed ? 0.5 : 1 }]}
          >
            <Ionicons name="close" size={22} color={colors.textSecondary} />
          </Pressable>
        </View>

        <View style={[styles.separator, { backgroundColor: colors.separator }]} />

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.group}>
            {SIDEBAR_NAV_ITEMS.map((item) => {
              const active = isRouteActive(item.href);
              return (
                <SidebarRow
                  key={item.href}
                  icon={active ? item.activeIcon : item.icon}
                  label={item.label}
                  active={active}
                  onPress={() => handleNavigate(item.href)}
                />
              );
            })}
          </View>
        </ScrollView>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    backgroundColor: "#000000",
  },
  drawer: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  drawerShadow: {
    shadowColor: "#000000",
    shadowOffset: { width: 2, height: 0 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 16,
  },
  header: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  logo: {
    width: 28,
    height: 28,
    borderRadius: 6,
  },
  closeBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  separator: {
    height: StyleSheet.hairlineWidth,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingVertical: spacing.sm,
  },
  group: {
    paddingVertical: spacing.xs,
  },
});
