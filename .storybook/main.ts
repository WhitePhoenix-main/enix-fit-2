import type { StorybookConfig } from "@storybook/react-vite";

export default {
  framework: "@storybook/react-vite",
  stories: ["../packages/ui/*.stories.tsx"],
  typescript: { reactDocgen: false },
} satisfies StorybookConfig;
