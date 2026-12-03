import React, { useEffect, useMemo, useRef, useState } from "react";
import {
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
import { useAuth } from "../../context/AuthContext";
import { useReduceMotion } from "../../hooks/useReduceMotion";
import { useTheme } from "../../theme/ThemeContext";
import { fonts, radius, spacing } from "../../theme/tokens";
import { SidebarRow } from "./SidebarRows";

export interface NavItem {
  label: string;
  href:
    | "/"
    | "/applications"
    | "/providers"
    | "/models"
    | "/logs"
    | "/routing"
    | "/settings"
    | "/docs";
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
}

const GATEWAY_NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/", icon: "grid-outline", activeIcon: "grid" },
  { label: "Applications", href: "/applications", icon: "apps-outline", activeIcon: "apps" },
  { label: "Providers", href: "/providers", icon: "server-outline", activeIcon: "server" },
  { label: "Models", href: "/models", icon: "cube-outline", activeIcon: "cube" },
  { label: "Routing", href: "/routing", icon: "git-branch-outline", activeIcon: "git-branch" },
  { label: "Logs", href: "/logs", icon: "list-outline", activeIcon: "list" },
];

const SYSTEM_NAV_ITEMS: NavItem[] = [
  { label: "Settings", href: "/settings", icon: "settings-outline", activeIcon: "settings" },
  { label: "API Docs", href: "/docs", icon: "document-text-outline", activeIcon: "document-text" },
];

export const SIDEBAR_NAV_ITEMS: NavItem[] = [
  ...GATEWAY_NAV_ITEMS,
  ...SYSTEM_NAV_ITEMS,
];

function formatHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url.replace(/^https?:\/\//, "");
  }
}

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
  const { user, serverUrl } = useAuth();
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
  const reduceMotion = useReduceMotion();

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
    outputRange: [0, 0.36],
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

  const host = serverUrl ? formatHost(serverUrl) : null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.backdrop,
          { opacity: backdropOpacity },
        ]}
      >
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
        {/* Minimal Brand Header */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <Image
              source={require("../../../assets/logo-transparent.png")}
              style={styles.logo}
              resizeMode="contain"
            />
            <Text style={[styles.brandName, { color: colors.text }]}>
              Noun API
            </Text>
          </View>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close sidebar"
            hitSlop={6}
            style={({ pressed }) => [
              styles.closeBtn,
              { opacity: pressed ? 0.5 : 1 },
            ]}
          >
            <Ionicons name="close" size={20} color={colors.textSecondary} />
          </Pressable>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={[styles.groupLabel, { color: colors.textTertiary }]}>
            Gateway
          </Text>
          <View style={styles.group}>
            {GATEWAY_NAV_ITEMS.map((item) => {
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

          <Text
            style={[
              styles.groupLabel,
              styles.groupLabelSpaced,
              { color: colors.textTertiary },
            ]}
          >
            System
          </Text>
          <View style={styles.group}>
            {SYSTEM_NAV_ITEMS.map((item) => {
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

        {/* Compact Account / Server Footer */}
        {user?.email || host ? (
          <Pressable
            onPress={() => handleNavigate("/settings")}
            style={({ pressed }) => [
              styles.footerCard,
              {
                backgroundColor: colors.surface,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            {user?.email ? (
              <Text
                style={[styles.footerEmail, { color: colors.text }]}
                numberOfLines={1}
              >
                {user.email}
              </Text>
            ) : null}
            {host ? (
              <View style={styles.footerHostRow}>
                <View
                  style={[styles.hostDot, { backgroundColor: colors.success }]}
                />
                <Text
                  style={[styles.footerHost, { color: colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {host}
                </Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}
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
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 14,
  },
  header: {
    height: 58,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: spacing.md + 4,
    paddingRight: spacing.sm,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm + 2,
  },
  logo: {
    width: 26,
    height: 26,
  },
  brandName: {
    fontFamily: fonts.semiBold,
    fontSize: 18,
    letterSpacing: -0.4,
  },
  closeBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  groupLabel: {
    fontFamily: fonts.medium,
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 0.7,
    marginLeft: spacing.md + 8,
    marginBottom: spacing.xs + 2,
  },
  groupLabelSpaced: {
    marginTop: spacing.md + 4,
  },
  group: {
    gap: 1,
  },
  footerCard: {
    marginHorizontal: spacing.sm + 4,
    marginBottom: spacing.sm + 4,
    paddingHorizontal: spacing.md - 2,
    paddingVertical: spacing.sm + 4,
    borderRadius: radius.card,
    gap: 4,
  },
  footerEmail: {
    fontFamily: fonts.medium,
    fontSize: 13,
  },
  footerHostRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  hostDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  footerHost: {
    fontFamily: fonts.regular,
    fontSize: 12,
    flex: 1,
  },
});
