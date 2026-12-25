import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { ProgramView } from "@enix/api-client";
import type { RuleForm } from "./engineModel";

type Trip = {
  program: string;
  version: number;
  slot: string;
  form: RuleForm;
};
type Memory = {
  trip: Trip | null;
  save: (trip: Trip) => void;
  selectGym: (gym: string) => void;
};
const Context = createContext<Memory | null>(null);

// The provider lives inside the unlocked member, never in the URL or device store.
export function GymTripProvider({
  destination,
  children,
}: {
  destination: string | null;
  children: ReactNode;
}) {
  const [trip, save] = useState<Trip | null>(null);
  useEffect(() => {
    save((previous) => (previous?.program === destination ? previous : null));
  }, [destination]);
  function selectGym(gymId: string) {
    save((previous) =>
      previous && previous.program === destination
        ? { ...previous, form: { ...previous.form, gymId } }
        : null,
    );
  }
  return (
    <Context.Provider value={{ trip, save, selectGym }}>
      {children}
    </Context.Provider>
  );
}

export function useGymTrip(program: ProgramView) {
  const memory = useContext(Context);
  const trip = memory?.trip;
  const draft =
    trip &&
    trip.program === program.id &&
    trip.version === program.version &&
    trip.slot === program.next?.id &&
    program.next.status === "pending"
      ? trip.form
      : undefined;
  function remember(form: RuleForm) {
    if (program.next?.status === "pending")
      memory?.save({
        program: program.id,
        version: program.version,
        slot: program.next.id,
        form,
      });
  }
  return { draft, remember };
}

export function useGymSelection() {
  return useContext(Context)?.selectGym;
}
