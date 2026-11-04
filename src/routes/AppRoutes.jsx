import {
    Routes,
    Route,
    Navigate,
    useNavigate,
} from "react-router-dom";

import Projects from "../pages/Projects";
import ProjectDetails from "../pages/ProjectDetails";
import TemplateEditor from "../pages/TemplateEditor";
import ExcelUploadPage from "../pages/ExcelUploadPage";
import BulkGenerationPage from "../pages/BulkGenerationPage";
import FeatureManagementPage from "../pages/FeatureManagementPage";
import { FeatureGate } from "../features/FeatureFlagsContext";

export default function AppRoutes({ user }) {
    const navigate = useNavigate();

    const handleOpenProject = (projectId) => {
        if (!projectId) {
            console.error(
                "Project ID is missing:",
                projectId
            );

            return;
        }

        navigate(`/projects/${projectId}`);
    };

    return (
        <Routes>
            {/* Projects page */}
            <Route
                path="/"
                element={
                    <Projects
                        onOpenProject={handleOpenProject}
                    />
                }
            />

            {/* Project details page */}
            <Route
                path="/projects/:projectId"
                element={<ProjectDetails />}
            />

            {/* Template editor page */}
            <Route
                path="/projects/:projectId/templates/:templateId/editor"
                element={
                    <FeatureGate
                        feature="template_editor"
                        featureName="Template editing"
                    >
                        <TemplateEditor />
                    </FeatureGate>
                }
            />

            <Route
                path="/projects/:projectId/excel-upload"
                element={
                    <FeatureGate
                        feature="excel_import"
                        featureName="Excel import"
                    >
                        <ExcelUploadPage />
                    </FeatureGate>
                }
            />

            <Route
                path="/projects/:projectId/bulk-generation"
                element={<BulkGenerationPage />}
            />

            <Route
                path="/admin/features"
                element={
                    user?.is_feature_admin ? (
                        <FeatureManagementPage />
                    ) : (
                        <Navigate to="/" replace />
                    )
                }
            />

            {/* Redirect unknown URLs to the projects page */}
            <Route
                path="*"
                element={<Navigate to="/" replace />}
            />
        </Routes>
    );
}
