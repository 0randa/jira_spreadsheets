export default {
  plugins: ['@atlaskit/stylelint-design-system'],
  rules: {
    'design-system/ensure-design-token-usage': [
      {
        color: true,
        spacing: true,
        typography: false,
        nonTokenCssVariables: false,
      },
      { severity: 'warning' },
    ],
    'design-system/no-deprecated-design-token-usage': [
      true,
      { severity: 'warning' },
    ],
    'design-system/no-unsafe-design-token-usage': [
      true,
      { severity: 'warning', fallbackUsage: 'optional' },
    ],
  },
}
