import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button, Field, Panel } from "./index";

function SetExample() {
  const [recorded, setRecorded] = useState(false);
  return (
    <Panel>
      <form
        style={{ display: "grid", gap: 16 }}
        onSubmit={(event) => {
          event.preventDefault();
          setRecorded(!recorded);
        }}
      >
        <strong>Жим штанги лёжа</strong>
        <Field
          label="Вес, кг"
          inputMode="decimal"
          defaultValue="62,5"
          required
          readOnly={recorded}
        />
        <Field
          label="Повторения"
          inputMode="numeric"
          defaultValue="8"
          required
          readOnly={recorded}
        />
        <Button type="submit" variant={recorded ? "outline" : "primary"}>
          {recorded ? "Изменить подход" : "Записать подход"}
        </Button>
      </form>
    </Panel>
  );
}

const meta = {
  title: "Enix Fit/Панель",
  id: "enix-panel",
  component: Panel,
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof Panel>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Example: Story = {
  name: "Подход",
  parameters: {
    heading: "Запись подхода",
    guidance:
      "Панель объединяет поля и одно основное действие. Измените значения и нажмите «Записать подход». Демо хранит изменения только до перезагрузки.",
  },
  render: () => <SetExample />,
};

export const Gallery: Story = {
  name: "Три направления в двух темах",
  parameters: {
    gallery: true,
    heading: "Сравнение направлений",
    guidance:
      "Одинаковые демоданные во всех шести вариантах. Каждую панель можно редактировать независимо. Изменения не отправляются на сервер.",
  },
  render: () => (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 310px), 1fr))",
        gap: 16,
      }}
    >
      {["dark", "light"].flatMap((theme) =>
        ["Carbon", "Pulse", "Tempo"].map((concept) => (
          <section
            key={concept + theme}
            data-concept={concept.toLowerCase()}
            data-theme={theme}
            style={{
              padding: 16,
              border: "1px solid var(--line)",
              borderRadius: "var(--radius)",
            }}
          >
            <h2
              style={{
                margin: "0 0 16px",
                font: '700 22px "Roboto Condensed Variable", sans-serif',
              }}
            >
              {concept} · {theme === "dark" ? "тёмная" : "светлая"}
            </h2>
            <SetExample />
          </section>
        )),
      )}
    </div>
  ),
};
