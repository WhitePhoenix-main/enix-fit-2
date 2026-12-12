import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Segment, Wordmark, Panel, Field, Sheet, Button } from "./index";

const meta = {
  title: "Enix/Carbon",
  parameters: {
    heading: "Carbon",
    guidance:
      "Эталон Enix Fit. Настройки меняют состояние только в этом примере.",
  },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
function Settings() {
  const [unit, setUnit] = useState<"kg" | "lb">("kg");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  return (
    <div
      data-concept="carbon"
      data-theme={theme}
      style={{ padding: 24, display: "grid", gap: 25 }}
    >
      <div className="wordmark">
        <Wordmark />
      </div>
      <Panel style={{ display: "grid", gap: 20 }}>
        <Field label="Имя" defaultValue="Алексей" />
        <Segment
          label="Вес"
          value={unit}
          choose={setUnit}
          options={[
            ["kg", "Килограммы"],
            ["lb", "Фунты"],
          ]}
        />
        <Segment
          label="Тема"
          value={theme}
          choose={setTheme}
          options={[
            ["dark", "Тёмная"],
            ["light", "Светлая"],
          ]}
        />
      </Panel>
    </div>
  );
}
export const Preferences: Story = {
  name: "Профиль и выбор единиц",
  render: () => <Settings />,
};

function LibrarySheet() {
  const [opened, open] = useState(false);
  return (
    <div data-concept="carbon" data-theme="dark" style={{ padding: 24 }}>
      <Button onClick={() => open(true)}>Открыть карточку</Button>
      {opened && (
        <Sheet
          title="Карточка упражнения"
          label="Закрыть"
          theme="dark"
          locale="ru"
          onClose={() => open(false)}
        >
          <Field label="Личная заметка" defaultValue="Скамья 2" />
        </Sheet>
      )}
    </div>
  );
}
export const ExerciseSheet: Story = {
  name: "Карточка упражнения",
  render: () => <LibrarySheet />,
};
