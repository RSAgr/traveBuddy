import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { TravelPlannerProvider } from "@/components/travel-planner/travel-planner-context";
import TravelPlannerPage from "@/pages/TravelPlannerPage";
import TripDetailsPage from "@/pages/TripDetailsPage";
import Conversation from "@/components/travel-planner/voice/Conversation";

function TravelPlannerLayout() {
    return (
        <TravelPlannerProvider>
            <Conversation />
            <Outlet />
        </TravelPlannerProvider>
    );
}

export default function App() {
    return (
        <Routes>
            <Route path="/" element={<Navigate to="/travel-planner" replace />} />
            <Route path="/travel-planner" element={<TravelPlannerLayout />}>
                <Route index element={<TravelPlannerPage />} />
                <Route path="details" element={<TripDetailsPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/travel-planner" replace />} />
        </Routes>
    );
}
