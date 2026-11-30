import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { radius, spacing, type } from "../../theme/tokens";

export function StatusBadge({ status }: { status: string }) {
  const { colors } = useTheme();

  const isSuccess = ["active", "healthy", "success", "enabled"].includes(status);
  const isWarning = ["rate_limited", "cooldown", "degraded", "quota_exhausted"].includes(status);
  const isDanger = ["invalid", "error", "unavailable"].includes(status);

  const fg = isSuccess
    ? colors.success
    : isWarning
    ? colors.warning
    : isDanger
    ? colors.danger
    : colors.textSecondary;

  return (
    <View
      style={[
        styles.badge,
        {
          borderColor: fg,
          backgroundColor: colors.surface,
        },
      ]}
    >
      <Text style={[type.caption, styles.text, { color: fg }]}>
        {status.replace(/_/g, " ")}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: "flex-start",
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 2,
  },
  text: {
    fontSize: 12,
    fontWeight: "500",
    textTransform: "capitalize",
  },
});
