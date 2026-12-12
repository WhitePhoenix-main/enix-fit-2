import type { Preview } from "@storybook/react-vite";
import "@fontsource-variable/manrope";
import "@fontsource-variable/roboto-condensed";
import "../packages/ui/theme.css";

export default {
  parameters: { layout: "fullscreen", controls: { expanded: true } },
  globalTypes: {
    concept: {
      description:
        "Carbon — утверждённый эталон. Pulse и Tempo сохранены для сравнения.",
      toolbar: {
        title: "Стиль",
        dynamicTitle: true,
        items: [
          { value: "carbon", title: "Carbon · эталон" },
          { value: "pulse", title: "Pulse · архив" },
          { value: "tempo", title: "Tempo · архив" },
        ],
      },
    },
    theme: {
      description: "Цветовая тема",
      toolbar: {
        title: "Тема",
        dynamicTitle: true,
        items: [
          { value: "dark", title: "Тёмная" },
          { value: "light", title: "Светлая" },
        ],
      },
    },
  },
  initialGlobals: { concept: "carbon", theme: "dark" },
  decorators: [
    (Story, { globals, parameters }) => (
      <main
        lang="ru"
        className="enix-story"
        data-concept={globals.concept}
        data-theme={globals.theme}
      >
        <style>{`
          .enix-story { min-height: 100dvh; padding: clamp(16px, 4vw, 48px); }
          :where(.enix-story, .enix-story *) { box-sizing: border-box; }
          :where(.enix-story button, .enix-story input) {
            font: inherit; color: inherit; background: transparent; border: 0;
          }
          .enix-story > p { max-width: 62ch; line-height: 1.6; margin: 0 0 24px; color: var(--muted); }
          .enix-story > h1 { margin: 0 0 8px; font-size: clamp(22px, 4vw, 32px); }
        `}</style>
        <h1>{parameters.heading}</h1>
        <p>{parameters.guidance}</p>
        <div style={{ maxWidth: parameters.gallery ? 1280 : 460 }}>
          <Story />
        </div>
      </main>
    ),
  ],
} satisfies Preview;
