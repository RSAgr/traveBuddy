import { createContext, useContext } from "react";

export const TravelPlannerContext = createContext(null);

export function useTravelPlanner() {
    return useContext(TravelPlannerContext);
}
