import React from "react";
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Switch,
  Text,
  View,
  ViewStyle,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTheme } from "../../theme/ThemeContext";
import { radius, spacing, type } from "../../theme/tokens";

export function Card({
  children,
  divided = false,
  style,
}: {
  children: React.ReactNode;
  divided?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, scheme } = useTheme();
  const items = React.Children.toArray(children).filter(Boolean);

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.separator },
        scheme === "light" && styles.cardShadow,
        style,
      ]}
    >
      {divided
        ? items.map((child, i) => (
            <React.Fragment key={i}>
              {i > 0 && (
                <View style={[styles.separator, { backgroundColor: colors.separator }]} />
              )}
              {child}
            </React.Fragment>
          ))
        : children}
    </View>
  );
}

export function SectionLabel({ children }: { children: string }) {
  const { colors } = useTheme();
  return (
    <Text style={[type.caption, styles.sectionLabel, { color: colors.textSecondary }]}>
      {children.toUpperCase()}
    </Text>
  );
}

export function NavRow({
  icon,
  title,
  subtitle,
  onPress,
  rightText,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  rightText?: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.navRow, { opacity: pressed ? 0.6 : 1 }]}
    >
      <View style={[styles.navIcon, { backgroundColor: colors.surface }]}>
        <Ionicons name={icon} size={18} color={colors.text} />
      </View>
      <View style={styles.navText}>
        <Text style={[type.body, { color: colors.text }]}>{title}</Text>
        {subtitle ? (
          <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {rightText ? (
        <Text style={[type.caption, { color: colors.textTertiary }]}>{rightText}</Text>
      ) : null}
      <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
    </Pressable>
  );
}

export function SwitchRow({
  icon,
  title,
  subtitle,
  value,
  onValueChange,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.navRow}>
      <View style={[styles.navIcon, { backgroundColor: colors.surface }]}>
        <Ionicons name={icon} size={18} color={colors.text} />
      </View>
      <View style={styles.navText}>
        <Text style={[type.body, { color: colors.text }]}>{title}</Text>
        {subtitle ? (
          <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        accessibilityLabel={title}
        trackColor={{ false: colors.separator, true: colors.accent }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  cardShadow: {
    boxShadow: "0 1px 3px rgba(0, 0, 0, 0.06)",
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: spacing.md,
  },
  sectionLabel: {
    fontWeight: "500",
    letterSpacing: 0.5,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    marginLeft: spacing.xs,
  },
  navRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 58,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  navIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  navText: {
    flex: 1,
    gap: 2,
  },
});
