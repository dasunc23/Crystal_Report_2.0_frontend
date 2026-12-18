import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
    ArrowLeft,
    Save,
    Plus,
    Trash2,
    Move,
    Image as ImageIcon,
    Barcode,
    Type,
    User,
    CreditCard,
    Upload,
    FileSpreadsheet,
    RefreshCw,
    Lock,
    Unlock,
} from "lucide-react";

import {
    getTemplateConfiguration,
    createTemplateElement,
    updateTemplateElement,
    updateTemplateConfiguration,
    getTemplateDesignPreview,
    uploadTemplateDesign,
} from "../api/templateApi";

const DEFAULT_FORM = {
    name: "",
    type: "static_text",
    side: "front",
    x_mm: 5,
    y_mm: 5,
    width_mm: 40,
    height_mm: 10,
    text: "",
    font_size: 12,
    text_color: "#111827",
    background_color: "#ffffff",
    opacity: 1,
    show_background: true,
    text_alignment: "left",
    font_weight: "normal",

    // Student Name mapping controls how the dynamic name is built.
    // "first_last" combines Excel First Name + Last Name with one space.
    name_mapping: "first_last",
};

const ELEMENT_DEFAULTS = {
    photo: {
        x_mm: 60,
        y_mm: 6.22,
        width_mm: 24,
        height_mm: 30,
        text: "",
        show_background: true,
    },
    barcode: {
        x_mm: 2,
        y_mm: 40,
        width_mm: 44,
        height_mm: 15,
        text: "",
        show_background: true,
    },
    student_name: {
        x_mm: 49,
        y_mm: 41,
        width_mm: 35,
        height_mm: 3,
        // Student Name is dynamic. The actual value comes from the imported
        // student record and is never stored as literal template text.
        text: "First Name Last Name",
        font_size: 12,
        text_color: "#ffffff",
        background_color: "#ffffff",
        opacity: 1,
        show_background: false,
        // Default mapping for the new Excel structure.
        name_mapping: "first_last",
    },
    student_id: {
        x_mm: 49,
        y_mm: 46,
        width_mm: 35,
        height_mm: 5,
        text: "Student ID",
        font_size: 8,
        text_color: "#111827",
        background_color: "#ffffff",
        opacity: 1,
        show_background: true,
        border_width_mm: 0.2,
        border_radius_mm: 1,
        text_alignment: "center",
        font_weight: "bold",
    },
    // NIC is stored in the student record JSON `data` field.
    // The editor uses the normalized Excel heading `nic` as its source.
    nic: {
        width_mm: 35,
        height_mm: 3,
        text: "NIC",
        font_size: 9,
        text_color: "#111827",
        background_color: "#ffffff",
        opacity: 1,
        show_background: false,
    },
    // Dynamic field: the backend supplies the current date when rendering.
    // The editor stores the placeholder only; it never takes the date from Excel.
    manufacture_date: {
        x_mm: 50,
        y_mm: 44,
        width_mm: 13,
        height_mm: 3,
        text: "{{manufacture_date}}",
        font_size: 7,
        text_color: "#111827",
        background_color: "#ffffff",
        opacity: 1,
        show_background: false,
    },
    static_text: {
        width_mm: 40,
        height_mm: 10,
        text: "Sample Text",
        show_background: false,
    },
};

const STUDENT_ID_PREVIEW_VALUE = "00000001";
// Back-side layouts support only static content and the E-Class logo.
const BACK_SIDE_ELEMENT_TYPES = ["eclass_logo", "manufacture_date", "static_text"];

function getResponseData(response) {
    if (!response) {
        return null;
    }

    if (response.data?.template) {
        return response.data;
    }

    if (response.template) {
        return response;
    }

    if (response.data?.data) {
        return response.data.data;
    }

    return response.data || response;
}

function getElementList(response) {
    const data = getResponseData(response);

    if (Array.isArray(data)) {
        return data;
    }

    if (Array.isArray(data?.elements)) {
        return data.elements;
    }

    return [];
}

function getCreatedElement(response) {
    const data = getResponseData(response);
    const element =
        data?.element ||
        data?.template_element ||
        (Array.isArray(data) ? data[0] : data);

    if (!element || typeof element !== "object") {
        throw new Error("The server did not return the created template element.");
    }

    const position = element.position || {};
    const size = element.size || {};
    const geometry = [
        element.x_mm ?? position.x_mm ?? position.x ?? element.x,
        element.y_mm ?? position.y_mm ?? position.y ?? element.y,
        element.width_mm ?? size.width_mm ?? size.width ?? element.width,
        element.height_mm ?? size.height_mm ?? size.height ?? element.height,
    ];

    if (
        geometry.some(
            (value) => value == null || !Number.isFinite(Number(value))
        )
    ) {
        throw new Error(
            "The server did not return the created element's position and size."
        );
    }

    return normalizeElement(element);
}

function hexToRgba(hex, opacity = 1) {
    const value = String(hex || "#ffffff").replace("#", "");
    const normalized = value.length === 3
        ? value.split("").map((char) => char + char).join("")
        : value;
    const red = parseInt(normalized.substring(0, 2), 16) || 255;
    const green = parseInt(normalized.substring(2, 4), 16) || 255;
    const blue = parseInt(normalized.substring(4, 6), 16) || 255;
    return `rgba(${red}, ${green}, ${blue}, ${Math.max(0, Math.min(1, Number(opacity) || 0))})`;
}

// Returns today's date only for the editor preview.
// The saved template uses {{manufacture_date}} so the backend can
// generate the real current date every time a card PDF is created.
function getCurrentManufactureDate() {
    const today = new Date();
    const day = String(today.getDate()).padStart(2, "0");
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const year = String(today.getFullYear()).slice(-2);

    return `${day}${month}${year}`;
}

function getManufactureDatePreviewText() {
    return getCurrentManufactureDate();
}

function normalizeElement(element) {
    const position = element.position || {};
    const size = element.size || {};
    const type = element.type || element.element_type || "static_text";
    const mapping =
        element.mapping ||
        element.dataMapping ||
        element.data_mapping ||
        null;

    return {
        ...element,
        side: type === "eclass_logo" ? "back" : element.side || "front",
        type,
        name: element.name || "",
        field_name:
            (type === "eclass_logo"
                ? "eclass_logo"
                : element.field_name) ||
            (type === "photo" || type === "manufacture_date" || type === "nic"
                ? type
                : null),

        x_mm: Number(
            element.x_mm ??
                position.x_mm ??
                position.x ??
                element.x ??
                0
        ),

        y_mm: Number(
            element.y_mm ??
                position.y_mm ??
                position.y ??
                element.y ??
                0
        ),

        width_mm: Number(
            element.width_mm ??
                size.width_mm ??
                size.width ??
                element.width ??
                20
        ),

        height_mm: Number(
            element.height_mm ??
                size.height_mm ??
                size.height ??
                element.height ??
                10
        ),

        visible: element.visible !== false,
        z_index: Number(element.z_index ?? 1),
        // Manufacture date is dynamic and must never be stored as a literal
        // Excel/date value. The backend replaces the placeholder with the
        // current date when the card PDF is generated.
        text:
            type === "manufacture_date"
                ? "{{manufacture_date}}"
                : element.text ||
                  element.properties?.text ||
                  "",
        mapping:
            type === "eclass_logo"
                ? null
                : mapping ||
            (type === "photo"
                ? { source_field: "photo", is_required: false }
                : type === "manufacture_date"
                ? { source_field: "manufacture_date", is_required: false }
                : type === "nic"
                ? { source_field: "nic", is_required: false }
                : null),
        properties: {
            font_size: 12,
            text_color: "#111827",
            background_color: "#ffffff",
            opacity: 1,
            // Use the normalized type here because API responses may use
            // element_type instead of type.
            show_background:
                type === "manufacture_date" || type === "eclass_logo"
                    ? false
                    : true,
            text_alignment:
                type === "student_id" ? "center" : "left",
            font_weight:
                type === "student_id" ? "bold" : "normal",

            // Student Name defaults to First Name + Last Name. This is stored
            // in properties so the backend knows how the dynamic value should
            // be resolved when the PDF is generated.
            name_mapping:
                type === "student_name"
                    ? "first_last"
                    : undefined,

            ...(element.properties || {}),
            locked: element.properties?.locked !== false,

            ...(type === "manufacture_date"
                ? { opacity: 1, show_background: false }
                : {}),
            ...(type === "eclass_logo" ? { show_background: false } : {}),
        },
    };
}

function migrateLegacyStarterElement(element) {
    if (element.side !== "front") {
        return element;
    }

    const legacyGeometry = {
        barcode: { x_mm: 5, y_mm: 5, width_mm: 40, height_mm: 15 },
        photo: { x_mm: 5, y_mm: 5, width_mm: 25, height_mm: 30 },
        student_id: { x_mm: 5, y_mm: 5, width_mm: 39, height_mm: 5 },
    }[element.type];

    const initialGeometry = {
        barcode: { x_mm: 2, y_mm: 40, width_mm: 44, height_mm: 15 },
        photo: { x_mm: 63, y_mm: 5.94, width_mm: 24, height_mm: 30 },
        student_id: { x_mm: 49, y_mm: 46, width_mm: 35, height_mm: 5 },
    }[element.type];
    const previousStudentIdDefault = {
        x_mm: 49,
        y_mm: 46.5,
        width_mm: 35,
        height_mm: 5,
    };
    // Migrate only photos that still match the previous untouched default.
    const previousPhotoDefault = {
        x_mm: 63,
        y_mm: 3,
        width_mm: 24,
        height_mm: 30,
    };

    const hasLegacyGeometry =
        legacyGeometry &&
        initialGeometry &&
        Object.entries(legacyGeometry).every(
            ([field, value]) => element[field] === value
        );
    const hasPreviousPhotoDefault =
        element.type === "photo" &&
        Object.entries(previousPhotoDefault).every(
            ([field, value]) => element[field] === value
        );
    const hasPreviousStudentIdDefault =
        element.type === "student_id" &&
        Object.entries(previousStudentIdDefault).every(
            ([field, value]) => element[field] === value
        );
    const hasLegacyStudentIdStyle =
        element.type === "student_id" &&
        previousStudentIdDefault &&
        Object.entries(previousStudentIdDefault).every(
            ([field, value]) => element[field] === value
        ) &&
        element.properties?.text_alignment === "left" &&
        element.properties?.font_weight === "normal";

    if (
        !hasLegacyGeometry &&
        !hasPreviousPhotoDefault &&
        !hasPreviousStudentIdDefault &&
        !hasLegacyStudentIdStyle
    ) {
        return element;
    }

    return {
        ...element,
        ...(hasLegacyGeometry ||
        hasPreviousPhotoDefault ||
        hasPreviousStudentIdDefault
            ? initialGeometry
            : {}),
        ...(element.type === "student_id"
            ? {
                  properties: {
                      ...(element.properties || {}),
                      border_width_mm:
                          element.properties?.border_width_mm ??
                          element.properties?.border_width ??
                          0.2,
                      border_radius_mm:
                          element.properties?.border_radius_mm ?? 1,
                      text_alignment: "center",
                      font_weight: "bold",
                  },
              }
            : {}),
    };
}

function getElementLabel(element) {
    if (element.type === "photo") {
        return "Student Photo";
    }

    if (element.type === "barcode") {
        return "Barcode";
    }

    if (element.type === "student_name") {
        return "Student Name";
    }

    if (element.type === "student_id") {
        return "Student ID";
    }

    if (element.type === "manufacture_date") {
        return "Manufacture Date";
    }

    if (element.type === "nic") {
        return "NIC";
    }

    if (element.type === "eclass_logo") {
        return "E-Class Logo";
    }

    return element.text || element.name || "Element";
}

function getElementIcon(type) {
    if (type === "photo" || type === "eclass_logo") {
        return <ImageIcon size={16} />;
    }

    if (type === "barcode") {
        return <Barcode size={16} />;
    }

    if (type === "student_name") {
        return <User size={16} />;
    }

    if (type === "student_id") {
        return <CreditCard size={16} />;
    }

    return <Type size={16} />;
}

function getErrorMessage(error, fallback) {
    const responseData = error?.response?.data;

    if (typeof responseData?.message === "string") {
        return responseData.message;
    }

    if (responseData?.errors) {
        return Object.values(responseData.errors)
            .flat()
            .join(" ");
    }

    if (typeof error?.message === "string") {
        return error.message;
    }

    return fallback;
}

export default function TemplateEditor() {
    const { projectId, templateId } = useParams();
    const navigate = useNavigate();

    const canvasRef = useRef(null);
    const previewUrlsRef = useRef([]);

    const [template, setTemplate] = useState(null);
    const [elements, setElements] = useState([]);
    const [selectedElementId, setSelectedElementId] = useState(null);
    const [activeSide, setActiveSide] = useState("front");

    const [elementForm, setElementForm] = useState(DEFAULT_FORM);

    const [frontPreview, setFrontPreview] = useState("");
    const [backPreview, setBackPreview] = useState("");

    const [frontFile, setFrontFile] = useState(null);
    const [backFile, setBackFile] = useState(null);
    const [designPdfFile, setDesignPdfFile] = useState(null);
    const [deletedElementIds, setDeletedElementIds] = useState([]);

    const [loading, setLoading] = useState(true);
    const [uploadingDesign, setUploadingDesign] = useState(false);
    const [saving, setSaving] = useState(false);

    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    const selectedElement = useMemo(() => {
        return (
            elements.find(
                (element) => String(element.id) === String(selectedElementId)
            ) || null
        );
    }, [elements, selectedElementId]);

    const widthMm = Number(
        template?.width_mm ||
            template?.dimensions?.width_mm ||
            template?.width ||
            92
    );

    const heightMm = Number(
        template?.height_mm ||
            template?.dimensions?.height_mm ||
            template?.height ||
            57
    );

    const visibleElements = elements.filter(
        (element) =>
            element.side === activeSide &&
            element.visible !== false &&
            (element.type !== "eclass_logo" || activeSide === "back")
    );

    useEffect(() => {
        loadEditorData();

        return () => {
            previewUrlsRef.current.forEach((url) => {
                URL.revokeObjectURL(url);
            });
        };
    }, [projectId, templateId]);

    useEffect(() => {
        if (!selectedElement) {
            setElementForm({
                ...DEFAULT_FORM,
                side: activeSide,
            });
            return;
        }

        setElementForm({
            name: selectedElement.name || "",
            type: selectedElement.type || "static_text",
            side: selectedElement.side || activeSide,
            x_mm: selectedElement.x_mm,
            y_mm: selectedElement.y_mm,
            width_mm: selectedElement.width_mm,
            height_mm: selectedElement.height_mm,

            // Show today's date in the editor so the user sees the actual
            // manufacture date. The save payload still stores the dynamic
            // {{manufacture_date}} placeholder, not this displayed date.
            text:
                selectedElement.type === "manufacture_date"
                    ? getManufactureDatePreviewText()
                    : selectedElement.type === "nic"
                    ? "NIC"
                    : selectedElement.text ||
                      selectedElement.properties?.text ||
                      "",
            font_size:
                selectedElement.properties?.font_size ||
                selectedElement.font_size ||
                12,
            text_color: selectedElement.properties?.text_color || "#111827",
            background_color: selectedElement.properties?.background_color || "#ffffff",
            opacity:
                selectedElement.type === "manufacture_date"
                    ? 1
                    : Number(selectedElement.properties?.opacity ?? 1),
            show_background:
                selectedElement.type === "manufacture_date"
                    ? false
                    : selectedElement.properties?.show_background !== false,
            text_alignment:
                selectedElement.properties?.text_alignment ||
                (selectedElement.type === "student_id" ? "center" : "left"),
            font_weight:
                selectedElement.properties?.font_weight ||
                (selectedElement.type === "student_id" ? "bold" : "normal"),

            // Only Student Name uses this mapping. Existing elements simply
            // keep the default value so the form remains controlled.
            name_mapping:
                selectedElement.type === "student_name"
                    ? selectedElement.properties?.name_mapping || "first_last"
                    : "first_last",
        });
    }, [selectedElement, activeSide]);

    // Refresh the displayed manufacture date periodically so the editor does
    // not keep showing yesterday's date if it stays open past midnight.
    useEffect(() => {
        if (!selectedElement || selectedElement.type !== "manufacture_date") {
            return undefined;
        }

        const refreshTimer = window.setInterval(() => {
            setElementForm((previous) => ({
                ...previous,
                text: getManufactureDatePreviewText(),
            }));
        }, 60 * 1000);

        return () => window.clearInterval(refreshTimer);
    }, [selectedElement]);

    async function loadEditorData() {
        try {
            setLoading(true);
            setError("");
            setSuccess("");

            const response = await getTemplateConfiguration(
                projectId,
                templateId
            );

            const data = getResponseData(response);

            const loadedTemplate =
                data?.template ||
                data?.project_template ||
                data;

            // Keep blank templates empty; users add each element explicitly.
            const apiElements = getElementList(response).map(
                normalizeElement
            );
            const loadedElements = apiElements.map(
                migrateLegacyStarterElement
            );
            const migratedLegacyLayout = loadedElements.some(
                (element, index) => element !== apiElements[index]
            );

            setTemplate(loadedTemplate);
            setElements(loadedElements);

            const firstActiveSideElement = loadedElements.find(
                (element) => element.side === activeSide
            );
            setSelectedElementId(
                (firstActiveSideElement || loadedElements[0] || {}).id || null
            );

            if (migratedLegacyLayout) {
                setSuccess(
                    "Starter box defaults updated locally. Click Save Template to save the changes."
                );
            }

            await Promise.all([
                loadDesignPreview("front"),
                loadDesignPreview("back"),
            ]);
        } catch (requestError) {
            console.error(requestError);

            setError(
                getErrorMessage(
                    requestError,
                    "Unable to load template configuration."
                )
            );
        } finally {
            setLoading(false);
        }
    }

    async function loadDesignPreview(side) {
        try {
            const response = await getTemplateDesignPreview(
                projectId,
                templateId,
                side
            );

            const contentType =
                response.headers?.["content-type"] ||
                response.headers?.["Content-Type"] ||
                "";

            if (!contentType.includes("image/")) {
                return;
            }

            const imageUrl = URL.createObjectURL(response.data);

            previewUrlsRef.current.push(imageUrl);

            if (side === "front") {
                if (frontPreview) URL.revokeObjectURL(frontPreview);
                setFrontPreview(imageUrl);
            } else {
                if (backPreview) URL.revokeObjectURL(backPreview);
                setBackPreview(imageUrl);
            }
        } catch (requestError) {
            console.warn(
                `Unable to load ${side} design preview.`,
                requestError
            );
        }
    }

    function handleUploadFileChange(event, fileType) {
        const file = event.target.files?.[0] || null;

        if (fileType === "pdf") {
            setDesignPdfFile(file);
            setFrontFile(null);
            setBackFile(null);
        }

        if (fileType === "front") {
            setFrontFile(file);
            setDesignPdfFile(null);
        }

        if (fileType === "back") {
            setBackFile(file);
            setDesignPdfFile(null);
        }
    }

    async function handleDesignUpload(event) {
        event.preventDefault();

        if (!frontFile && !backFile && !designPdfFile) {
            setError("Please select a design file first.");
            setSuccess("");
            return;
        }

        const formData = new FormData();

        if (designPdfFile) {
            formData.append("design_pdf", designPdfFile);
        } else {
            if (frontFile) {
                formData.append("front_design", frontFile);
            }

            if (backFile) {
                formData.append("back_design", backFile);
            }
        }

        try {
            setUploadingDesign(true);
            setError("");
            setSuccess("");

            const response = await uploadTemplateDesign(
                projectId,
                templateId,
                formData
            );

            const data = getResponseData(response);

            if (data?.template) {
                setTemplate(data.template);
            }

            setFrontFile(null);
            setBackFile(null);
            setDesignPdfFile(null);

            await Promise.all([
                loadDesignPreview("front"),
                loadDesignPreview("back"),
            ]);

            setSuccess("Template design uploaded successfully.");
        } catch (requestError) {
            console.error(requestError);

            setError(
                getErrorMessage(
                    requestError,
                    "Design upload failed."
                )
            );
        } finally {
            setUploadingDesign(false);
        }
    }

    function updateSelectedElement(field, value) {
        if (!selectedElementId) {
            return;
        }

        setElements((previous) =>
            previous.map((element) => {
                if (
                    String(element.id) !== String(selectedElementId)
                ) {
                    return element;
                }

                const numericFields = [
                    "x_mm",
                    "y_mm",
                    "width_mm",
                    "height_mm",
                    "font_size",
                ];
                if (field === "font_size") {
                    return {
                        ...element,
                        properties: {
                            ...(element.properties || {}),
                            font_size: Number(value) || 12,
                        },
                    };
                }

                if (
                    [
                        "text_color",
                        "background_color",
                        "opacity",
                        "show_background",
                        "name_mapping",
                        "text_alignment",
                        "font_weight",
                    ].includes(field)
                ) {
                    return {
                        ...element,
                        properties: {
                            ...(element.properties || {}),
                            [field]:
                                field === "opacity"
                                    ? Number(value)
                                    : value,
                        },
                    };
                }

                if (field === "text") {
                    // Manufacture date must remain dynamic. Do not allow a
                    // literal date to be saved as the element's template text.
                    const nextText =
                        element.type === "manufacture_date"
                            ? "{{manufacture_date}}"
                            : value;

                    return {
                        ...element,
                        text: nextText,
                        properties: {
                            ...(element.properties || {}),
                            text: nextText,
                        },
                    };
                }

                return {
                    ...element,
                    [field]: numericFields.includes(field)
                        ? Number(value)
                        : value,
                };
            })
        );

        setElementForm((previous) => ({
            ...previous,
            [field]: value,
        }));
    }

    function handleFormChange(event) {
        const { name, value } = event.target;

        setElementForm((previous) => ({
            ...previous,
            [name]: value,
        }));

        if (selectedElementId) {
            updateSelectedElement(name, value);
        }
    }

    function handleTypeChange(event) {
        const type = event.target.value;
        if (
            (activeSide === "back" &&
                !BACK_SIDE_ELEMENT_TYPES.includes(type)) ||
            (activeSide === "front" && type === "eclass_logo")
        ) {
            return;
        }

        if (
            type === "eclass_logo" &&
            (activeSide !== "back" || selectedElementId)
        ) {
            return;
        }

        const defaults =
            ELEMENT_DEFAULTS[type] || ELEMENT_DEFAULTS.static_text;
        const isNewStudentId = type === "student_id" && !selectedElementId;
        const nextForm = {
            ...DEFAULT_FORM,
            ...elementForm,
            type,
            x_mm: selectedElementId
                ? elementForm.x_mm
                : isNewStudentId
                ? Math.max(0, widthMm - 8 - defaults.width_mm)
                : defaults.x_mm ?? elementForm.x_mm,
            y_mm: selectedElementId
                ? elementForm.y_mm
                : isNewStudentId
                ? Math.max(0, heightMm - 6 - defaults.height_mm)
                : defaults.y_mm ?? elementForm.y_mm,
            width_mm: defaults.width_mm,
            height_mm: defaults.height_mm,
            // Show today's date in the editor, while the save logic still
            // stores the dynamic placeholder for backend PDF generation.
            text:
                type === "manufacture_date"
                    ? getManufactureDatePreviewText()
                    : type === "nic"
                    ? "NIC"
                    : defaults.text,
            font_size: defaults.font_size ?? elementForm.font_size ?? 12,
            text_color: defaults.text_color ?? elementForm.text_color ?? "#111827",
            background_color: defaults.background_color ?? elementForm.background_color ?? "#ffffff",
            opacity: defaults.opacity ?? elementForm.opacity ?? 1,
            text_alignment:
                type === "student_id"
                    ? defaults.text_alignment
                    : elementForm.text_alignment || DEFAULT_FORM.text_alignment,
            font_weight:
                type === "student_id"
                    ? defaults.font_weight
                    : elementForm.font_weight || DEFAULT_FORM.font_weight,
            show_background:
                type === "manufacture_date"
                    ? false
                    : defaults.show_background !== false,

            // Student Name uses First Name + Last Name by default.
            name_mapping:
                type === "student_name"
                    ? elementForm.name_mapping || defaults.name_mapping || "first_last"
                    : elementForm.name_mapping || "first_last",
        };
        setElementForm(nextForm);
        if (selectedElementId) {
            Object.entries(nextForm).forEach(([field, value]) => {
                if ([
                        "name",
                        "type",
                        "side",
                        "x_mm",
                        "y_mm",
                        "width_mm",
                        "height_mm",
                        "text",
                        "font_size",
                        "text_color",
                        "background_color",
                        "opacity",
                        "show_background",
                        "name_mapping",
                        "text_alignment",
                        "font_weight",
                    ].includes(field)) {
                    updateSelectedElement(field, value);
                }
            });
        }
    }

    function handleAddElement(event) {
        event.preventDefault();

        // Enforce the back-side type restrictions even if the form state is invalid.
        if (
            (activeSide === "back" &&
                !BACK_SIDE_ELEMENT_TYPES.includes(elementForm.type)) ||
            (activeSide === "front" && elementForm.type === "eclass_logo")
        ) {
            setError(
                activeSide === "back"
                    ? "The back side supports only E-Class Logo, Manufacture Date, and Static Text."
                    : "E-Class Logo can only be added to the back side."
            );
            setSuccess("");
            return;
        }

        if (elementForm.type === "eclass_logo") {
            if (activeSide !== "back" || selectedElementId) {
                return;
            }

            // Keep the new logo local until Save Template is clicked.
            const stagedLogo = normalizeElement({
                id: `temporary-${Date.now()}`,
                name: "E-Class Logo",
                type: "eclass_logo",
                side: "back",
                field_name: "eclass_logo",
                x_mm: 60,
                y_mm: 37,
                width_mm: 26,
                height_mm: 12,
                visible: true,
                z_index: elements.length + 1,
                mapping: null,
                properties: { show_background: false },
            });

            setElements((previous) => [...previous, stagedLogo]);
            setSelectedElementId(stagedLogo.id);
            setSuccess(
                "E-Class Logo added locally. Click Save Template to create it."
            );
            setError("");
            return;
        }

        const defaults =
            ELEMENT_DEFAULTS[elementForm.type] || ELEMENT_DEFAULTS.static_text;
        // Keep manufacture date dynamic. The editor stores the placeholder,
        // while the backend generates the current date for the final PDF.
        const nextProperties = {
            font_size: Number(elementForm.font_size) || 12,
            text:
                elementForm.type === "manufacture_date"
                    ? "{{manufacture_date}}"
                    : elementForm.type === "nic"
                    ? "NIC"
                    : elementForm.text || defaults.text,
            text_color: elementForm.text_color || "#111827",
            background_color: elementForm.background_color || "#ffffff",
            opacity:
                elementForm.type === "manufacture_date"
                    ? 1
                    : Number(elementForm.opacity ?? 1),
            show_background:
                elementForm.type === "manufacture_date"
                    ? false
                    : elementForm.show_background !== false,
            text_alignment: elementForm.text_alignment || "left",
            font_weight: elementForm.font_weight || "normal",

            // Store the Student Name mapping with the element so the backend
            // can combine First Name and Last Name during PDF rendering.
            name_mapping:
                elementForm.type === "student_name"
                    ? elementForm.name_mapping || "first_last"
                    : undefined,
            ...(elementForm.type === "student_id"
                ? {
                      border_width_mm: defaults.border_width_mm,
                      border_radius_mm: defaults.border_radius_mm,
                  }
                : {}),
        };

        // When an element is selected, this button updates that element instead
        // of creating a duplicate. Changes remain local until Save Template
        // is clicked.
        if (selectedElementId) {
            setElements((previous) =>
                previous.map((element) =>
                    String(element.id) === String(selectedElementId)
                        ? normalizeElement({
                              ...element,
                              name:
                                  elementForm.name.trim() ||
                                  getElementLabel({
                                      type: elementForm.type,
                                      text: elementForm.text || defaults.text,
                                  }),
                              type: elementForm.type,
                              field_name:
                                  elementForm.type === "photo"
                                      ? "photo"
                                      : elementForm.type === "manufacture_date"
                                      ? "manufacture_date"
                                      : elementForm.type === "nic"
                                      ? "nic"
                                      : element.field_name || null,
                              mapping:
                                  elementForm.type === "photo"
                                      ? {
                                            source_field: "photo",
                                            is_required: false,
                                        }
                                      : elementForm.type === "manufacture_date"
                                      ? {
                                            source_field: "manufacture_date",
                                            is_required: false,
                                        }
                                      : elementForm.type === "nic"
                                      ? {
                                            source_field: "nic",
                                            is_required: false,
                                        }
                                      : element.mapping || null,
                              side: elementForm.side || element.side || activeSide,
                              x_mm: Number(elementForm.x_mm) || 0,
                              y_mm: Number(elementForm.y_mm) || 0,
                              width_mm: Number(elementForm.width_mm) || defaults.width_mm,
                              height_mm: Number(elementForm.height_mm) || defaults.height_mm,
                              // Manufacture date is always stored as a dynamic placeholder.
                              text:
                                  elementForm.type === "manufacture_date"
                                      ? "{{manufacture_date}}"
                                      : elementForm.text || defaults.text,
                              properties: {
                                  ...(element.properties || {}),
                                  ...nextProperties,
                              },
                          })
                        : element
                )
            );
            setSuccess("Element updated locally. Click Save Template to save it.");
            setError("");
            return;
        }

        const newElement = normalizeElement({
            id: `temporary-${Date.now()}`,
            name:
                elementForm.name.trim() ||
                getElementLabel({
                    type: elementForm.type,
                    text: elementForm.text || defaults.text,
                }),
            type: elementForm.type,
            field_name:
                elementForm.type === "photo"
                    ? "photo"
                    : elementForm.type === "manufacture_date"
                    ? "manufacture_date"
                    : elementForm.type === "nic"
                    ? "nic"
                    : null,
            mapping:
                elementForm.type === "photo"
                    ? { source_field: "photo", is_required: false }
                    : elementForm.type === "manufacture_date"
                    ? {
                          source_field: "manufacture_date",
                          is_required: false,
                      }
                    : elementForm.type === "nic"
                    ? {
                          source_field: "nic",
                          is_required: false,
                      }
                    : null,
            side: activeSide,
            x_mm: Number(elementForm.x_mm) || 0,
            y_mm: Number(elementForm.y_mm) || 0,
            width_mm: Number(elementForm.width_mm) || defaults.width_mm,
            height_mm: Number(elementForm.height_mm) || defaults.height_mm,
            // Student Name is dynamic and should not be saved as literal
            // sample text. The preview uses a friendly placeholder instead.
            text:
                elementForm.type === "student_name"
                    ? "First Name Last Name"
                    : elementForm.type === "nic"
                    ? "NIC"
                    : elementForm.text || defaults.text,
            visible: true,
            z_index: elements.length + 1,
            properties: nextProperties,
        });

        setElements((previous) => [...previous, newElement]);
        setSelectedElementId(newElement.id);
        setSuccess("Element added locally. Click Save Template to save it.");
        setError("");
    }

    function handleDeleteElement(elementId = selectedElementId) {
        if (!elementId) {
            return;
        }

        const existingElement = elements.find(
            (element) => String(element.id) === String(elementId)
        );
        if (existingElement?.id && !String(existingElement.id).startsWith("temporary-")) {
            setDeletedElementIds((previous) =>
                previous.includes(existingElement.id)
                    ? previous
                    : [...previous, existingElement.id]
            );
        }

        setElements((previous) =>
            previous.filter(
                (element) => String(element.id) !== String(elementId)
            )
        );

        if (String(selectedElementId) === String(elementId)) {
            setSelectedElementId(null);
        }

        setSuccess(
            "Element removed locally. Click Save Template to confirm."
        );
        setError("");
    }

    function toggleElementLock(element) {
        const isLocked = element.properties?.locked === true;

        setSelectedElementId(element.id);
        setElements((previous) =>
            previous.map((item) =>
                String(item.id) === String(element.id)
                    ? {
                          ...item,
                          properties: {
                              ...(item.properties || {}),
                              locked: !isLocked,
                          },
                      }
                    : item
            )
        );
        setSuccess(
            `${getElementLabel(element)} ${isLocked ? "unlocked" : "locked"}. Click Save Template to save the change.`
        );
        setError("");
    }

    function getPointerPosition(event) {
        const canvas = canvasRef.current;

        if (!canvas) {
            return null;
        }

        const rect = canvas.getBoundingClientRect();

        if (!rect.width || !rect.height) {
            return null;
        }

        const x =
            ((event.clientX - rect.left) / rect.width) *
            widthMm;

        const y =
            ((event.clientY - rect.top) / rect.height) *
            heightMm;

        return {
            x_mm: Math.max(0, Math.min(x, widthMm)),
            y_mm: Math.max(0, Math.min(y, heightMm)),
        };
    }

    function handleElementPointerDown(event, element) {
        event.stopPropagation();
        event.preventDefault();

        setSelectedElementId(element.id);

        if (element.properties?.locked === true) {
            return;
        }

        const start = getPointerPosition(event);

        if (!start) {
            return;
        }

        const startElement = {
            x_mm: element.x_mm,
            y_mm: element.y_mm,
        };

        function handlePointerMove(moveEvent) {
            const current = getPointerPosition(moveEvent);

            if (!current) {
                return;
            }

            const nextX = Math.max(
                0,
                Math.min(
                    widthMm - element.width_mm,
                    startElement.x_mm +
                        current.x_mm -
                        start.x_mm
                )
            );

            const nextY = Math.max(
                0,
                Math.min(
                    heightMm - element.height_mm,
                    startElement.y_mm +
                        current.y_mm -
                        start.y_mm
                )
            );

            setElements((previous) =>
                previous.map((item) =>
                    String(item.id) === String(element.id)
                        ? {
                              ...item,
                              x_mm: Number(nextX.toFixed(2)),
                              y_mm: Number(nextY.toFixed(2)),
                          }
                        : item
                )
            );

            setElementForm((previous) => ({
                ...previous,
                x_mm: Number(nextX.toFixed(2)),
                y_mm: Number(nextY.toFixed(2)),
            }));
        }

        function handlePointerUp() {
            window.removeEventListener(
                "pointermove",
                handlePointerMove
            );

            window.removeEventListener(
                "pointerup",
                handlePointerUp
            );
        }

        window.addEventListener(
            "pointermove",
            handlePointerMove
        );

        window.addEventListener(
            "pointerup",
            handlePointerUp,
            { once: true }
        );
    }

    function handleResizePointerDown(event, element) {
        event.stopPropagation();
        event.preventDefault();

        setSelectedElementId(element.id);

        if (element.properties?.locked === true) {
            return;
        }

        const start = getPointerPosition(event);

        if (!start) {
            return;
        }

        const startSize = {
            width_mm: element.width_mm,
            height_mm: element.height_mm,
        };

        function handlePointerMove(moveEvent) {
            const current = getPointerPosition(moveEvent);

            if (!current) {
                return;
            }

            const nextWidth = Math.max(
                5,
                Math.min(
                    widthMm - element.x_mm,
                    startSize.width_mm +
                        current.x_mm -
                        start.x_mm
                )
            );

            const nextHeight = Math.max(
                5,
                Math.min(
                    heightMm - element.y_mm,
                    startSize.height_mm +
                        current.y_mm -
                        start.y_mm
                )
            );

            setElements((previous) =>
                previous.map((item) =>
                    String(item.id) === String(element.id)
                        ? {
                              ...item,
                              width_mm: Number(
                                  nextWidth.toFixed(2)
                              ),
                              height_mm: Number(
                                  nextHeight.toFixed(2)
                              ),
                          }
                        : item
                )
            );

            setElementForm((previous) => ({
                ...previous,
                width_mm: Number(nextWidth.toFixed(2)),
                height_mm: Number(nextHeight.toFixed(2)),
            }));
        }

        function handlePointerUp() {
            window.removeEventListener(
                "pointermove",
                handlePointerMove
            );

            window.removeEventListener(
                "pointerup",
                handlePointerUp
            );
        }

        window.addEventListener(
            "pointermove",
            handlePointerMove
        );

        window.addEventListener(
            "pointerup",
            handlePointerUp,
            { once: true }
        );
    }

    async function handleSaveTemplate() {
        try {
            setSaving(true);
            setError("");
            setSuccess("");

            // Pending logos use the element endpoint after the configuration is saved.
            const configurationElements = elements.filter(
                (element) =>
                    !(
                        element.type === "eclass_logo" &&
                        String(element.id).startsWith("temporary-")
                    )
            );
            const payload = {
                width_mm: widthMm,
                height_mm: heightMm,

                delete_element_ids: deletedElementIds,
                elements: configurationElements.map((element) => ({
                    ...(String(element.id).startsWith("temporary-")
                        ? {}
                        : { id: element.id }),

                    side: element.side,
                    type: element.type,
                    name: element.name || null,
                    field_name:
                        element.type === "manufacture_date"
                            ? "manufacture_date"
                            : element.type === "nic"
                            ? "nic"
                            : element.field_name || null,

                    x_mm: Number(element.x_mm),
                    y_mm: Number(element.y_mm),
                    
                    width_mm: Number(element.width_mm),
                    height_mm: Number(element.height_mm),

                    visible:
                        element.type === "manufacture_date"
                            ? true
                            : element.visible !== false,

                    properties: {
                        ...(element.properties || {}),

                        // Student Name is dynamic. Keep the selected mapping
                        // and do not save the preview/sample text as the value.
                        ...(element.type === "student_name"
                            ? {
                                  name_mapping:
                                      element.properties?.name_mapping ||
                                      "first_last",
                              }
                            : {}),

                        ...(element.type === "manufacture_date"
                            ? {
                                  // Store only the dynamic placeholder. The
                                  // backend supplies the current date.
                                  text: "{{manufacture_date}}",
                                  opacity: 1,
                                  show_background: false,
                              }
                            : element.type === "student_name"
                            ? {}
                            : element.text
                            ? { text: element.text }
                            : {}),
                    },

                    z_index: Number(element.z_index || 1),

                    mapping:
                        element.type === "manufacture_date"
                            ? {
                                  source_field: "manufacture_date",
                                  is_required: false,
                              }
                            : element.type === "nic"
                            ? {
                                  source_field: "nic",
                                  is_required: false,
                              }
                            : element.mapping
                            ? {
                                  source_field:
                                      element.mapping.source_field,
                                  is_required:
                                      element.mapping.is_required ??
                                      false,
                              }
                            : null,
                    })),
            };

            const response = await updateTemplateConfiguration(
                projectId,
                templateId,
                payload
            );

            const logoElements = elements.filter(
                (element) => element.type === "eclass_logo"
            );
            const savedLogos = await Promise.all(
                logoElements.map(async (element) => {
                    const isNewElement = String(element.id).startsWith(
                        "temporary-"
                    );
                    let savedLogo = element;
                    let elementId = element.id;

                    if (isNewElement) {
                        savedLogo = getCreatedElement(
                            await createTemplateElement(templateId, {
                                side: "back",
                                type: "eclass_logo",
                                field_name: "eclass_logo",
                            })
                        );
                        elementId = savedLogo.id;

                        if (!elementId) {
                            throw new Error(
                                "The server did not return the created element's ID."
                            );
                        }
                    }

                    const geometry = isNewElement ? element : savedLogo;

                    // Reapply editor geometry because the create endpoint may return a different default position.
                    await updateTemplateElement(templateId, elementId, {
                        side: "back",
                        type: "eclass_logo",
                        field_name: "eclass_logo",
                        x_mm: Number(geometry.x_mm),
                        y_mm: Number(geometry.y_mm),
                        width_mm: Number(geometry.width_mm),
                        height_mm: Number(geometry.height_mm),
                        visible: geometry.visible !== false,
                        z_index: Number(geometry.z_index || 1),
                        properties: geometry.properties || {},
                        mapping: null,
                    });

                    return normalizeElement({
                        ...(isNewElement ? savedLogo : element),
                        ...(isNewElement
                            ? {
                                  x_mm: element.x_mm,
                                  y_mm: element.y_mm,
                                  width_mm: element.width_mm,
                                  height_mm: element.height_mm,
                                  properties: element.properties,
                              }
                            : {}),
                        id: elementId,
                    });
                })
            );

            const savedElements = getElementList(response).map(
                normalizeElement
            );

            setElements([
                ...savedElements.filter(
                    (element) => element.type !== "eclass_logo"
                ),
                ...savedLogos,
            ]);
            setDeletedElementIds([]);

            setSuccess(
                "Template configuration saved successfully."
            );
        } catch (requestError) {
            console.error(requestError);

            setError(
                getErrorMessage(
                    requestError,
                    "Unable to save template configuration."
                )
            );
        } finally {
            setSaving(false);
        }
    }

    if (loading) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-slate-100">
                <p className="text-slate-600">
                    Loading template editor...
                </p>
            </div>
        );
    }

    function handleUploadExcel() {
        if (!projectId || !templateId) {
            setError(
                "Unable to open Excel upload because the project or template ID is missing."
            );
            setSuccess("");
            return;
        }

        navigate(`/projects/${projectId}/excel-upload`, {
            state: {
                projectId: String(projectId),
                templateId: String(templateId),
                templateName:
                    template?.name ||
                    template?.template_name ||
                    `Template ${templateId}`,
            },
        });
    }

    return (
        <div className="min-h-screen bg-slate-100">
            <header className="border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={() => navigate(-1)}
                            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                        >
                            <ArrowLeft size={20} />
                        </button>

                        <div>
                            <h1 className="text-xl font-bold text-[#07345d]">
                                Template Editor
                            </h1>

                            <p className="text-sm text-slate-500">
                                {template?.name ||
                                    template?.template_name ||
                                    "Unnamed Template"}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleUploadExcel}
                            className="flex items-center gap-2 rounded-lg border border-[#1688bd] bg-white px-4 py-2 font-medium text-[#1688bd] transition hover:bg-[#eaf7fc] focus:outline-none focus:ring-2 focus:ring-[#1688bd] focus:ring-offset-2"
                        >
                            <FileSpreadsheet size={18} />
                            Upload Excel
                        </button>

                        <button
                            type="button"
                            onClick={handleSaveTemplate}
                            disabled={saving}
                            className="flex items-center gap-2 rounded-lg bg-[#1688bd] px-4 py-2 font-medium text-white transition hover:bg-[#11739f] focus:outline-none focus:ring-2 focus:ring-[#1688bd] focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            <Save size={18} />
                            {saving ? "Saving..." : "Save Template"}
                        </button>
                    </div>
                </div>
            </header>

            <main className="grid grid-cols-1 gap-6 px-4 py-6 sm:px-6 xl:grid-cols-[280px_minmax(0,1fr)_320px]">
                <aside className="space-y-6">
                    <section className="rounded-xl bg-white p-4 shadow-sm">
                        <h2 className="mb-4 text-lg font-semibold text-[#07345d]">
                            Upload Design
                        </h2>

                        <form
                            onSubmit={handleDesignUpload}
                            className="space-y-4"
                        >
                            {/* Two-page PDF */}
                            <div>
                                <label className="mb-2 block text-sm font-medium text-slate-700">
                                    Two-page PDF
                                </label>

                                <label
                                    htmlFor="design-pdf"
                                    className="group flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-[#1688bd] bg-[#f4fbfe] px-4 py-5 text-center transition hover:bg-[#eaf7fc]"
                                >
                                    <Upload
                                        size={26}
                                        className="mb-2 text-[#1688bd]"
                                    />

                                    <span className="text-sm font-semibold text-[#07345d]">
                                        Upload Two-Page PDF
                                    </span>

                                    <span className="mt-1 text-xs text-slate-500">
                                        Click to browse
                                    </span>

                                    <input
                                        id="design-pdf"
                                        type="file"
                                        accept=".pdf"
                                        onChange={(event) =>
                                            handleUploadFileChange(
                                                event,
                                                "pdf"
                                            )
                                        }
                                        className="hidden"
                                    />
                                </label>

                                {designPdfFile && (
                                    <div className="mt-2 flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
                                        <span>✓</span>
                                        <span className="min-w-0 flex-1 truncate">
                                            {designPdfFile.name}
                                        </span>
                                    </div>
                                )}

                            </div>

                            {/* OR */}
                            <div className="flex items-center gap-3 py-1">
                                <div className="h-px flex-1 bg-slate-200"></div>

                                <span className="text-xs font-medium text-slate-400">
                                    OR
                                </span>

                                <div className="h-px flex-1 bg-slate-200"></div>
                            </div>

                            <p className="text-center text-xs text-slate-500">
                                Upload front and back designs separately
                            </p>

                            {/* Front Design */}
                            <div>
                                <label className="mb-2 block text-sm font-medium text-slate-700">
                                    Front Design
                                </label>

                                <label
                                    htmlFor="front-design"
                                    className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center transition hover:border-[#1688bd] hover:bg-[#f4fbfe]"
                                >
                                    <Upload
                                        size={24}
                                        className="mb-2 text-[#1688bd]"
                                    />

                                    <span className="text-sm font-semibold text-[#07345d]">
                                        Upload Front Design
                                    </span>

                                    <span className="mt-1 text-xs text-slate-500">
                                        Click to browse
                                    </span>

                                    <input
                                        id="front-design"
                                        type="file"
                                        accept="image/png,image/jpeg,image/webp,application/pdf"
                                        onChange={(event) =>
                                            handleUploadFileChange(
                                                event,
                                                "front"
                                            )
                                        }
                                        className="hidden"
                                    />
                                </label>

                                {frontFile && (
                                    <div className="mt-2 flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
                                        <span>✓</span>
                                        <span className="min-w-0 flex-1 truncate">
                                            {frontFile.name}
                                        </span>
                                    </div>
                                )}
                            </div>

                            {/* Back Design */}
                            <div>
                                <label className="mb-2 block text-sm font-medium text-slate-700">
                                    Back Design
                                </label>

                                <label
                                    htmlFor="back-design"
                                    className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center transition hover:border-[#1688bd] hover:bg-[#f4fbfe]"
                                >
                                    <Upload
                                        size={24}
                                        className="mb-2 text-[#1688bd]"
                                    />

                                    <span className="text-sm font-semibold text-[#07345d]">
                                        Upload Back Design
                                    </span>

                                    <span className="mt-1 text-xs text-slate-500">
                                        Click to browse
                                    </span>

                                    <input
                                        id="back-design"
                                        type="file"
                                        accept="image/png,image/jpeg,image/webp,application/pdf"
                                        onChange={(event) =>
                                            handleUploadFileChange(
                                                event,
                                                "back"
                                            )
                                        }
                                        className="hidden"
                                    />
                                </label>

                                {backFile && (
                                    <div className="mt-2 flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
                                        <span>✓</span>
                                        <span className="min-w-0 flex-1 truncate">
                                            {backFile.name}
                                        </span>
                                    </div>
                                )}
                            </div>

                            {/* Upload button */}
                            <button
                                type="submit"
                                disabled={uploadingDesign}
                                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#1688bd] px-4 py-2.5 text-white transition hover:bg-[#11739f] disabled:opacity-50"
                            >
                                {uploadingDesign ? (
                                    <RefreshCw
                                        size={17}
                                        className="animate-spin"
                                    />
                                ) : (
                                    <Upload size={17} />
                                )}

                                {uploadingDesign
                                    ? "Uploading..."
                                    : "Upload Design"}
                            </button>
                        </form>
                    </section>

                    <section className="rounded-xl bg-white p-4 shadow-sm">
                        <h2 className="mb-4 text-lg font-semibold text-[#07345d]">
                            Elements
                        </h2>

                        <div className="mb-4 flex gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    setActiveSide("front");
                                    setSelectedElementId(null);
                                }}
                                className={`flex-1 rounded-lg px-3 py-2 text-sm ${
                                    activeSide === "front"
                                        ? "bg-[#1688bd] text-white"
                                        : "bg-slate-100 text-slate-600"
                                }`}
                            >
                                Front
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setActiveSide("back");
                                    setSelectedElementId(null);
                                }}
                                className={`flex-1 rounded-lg px-3 py-2 text-sm ${
                                    activeSide === "back"
                                        ? "bg-[#1688bd] text-white"
                                        : "bg-slate-100 text-slate-600"
                                }`}
                            >
                                Back
                            </button>
                        </div>

                        <div className="space-y-2">
                            {elements
                                .filter(
                                    (element) =>
                                        element.side === activeSide
                                )
                                .map((element) => (
                                    <div
                                        key={element.id}
                                        className={`flex items-center justify-between rounded-lg border p-3 ${
                                            String(
                                                selectedElementId
                                            ) === String(element.id)
                                                ? "border-[#1688bd] bg-[#eaf7fc]"
                                                : "border-slate-200"
                                        }`}
                                    >
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setSelectedElementId(
                                                    element.id
                                                )
                                            }
                                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                                        >
                                            {getElementIcon(
                                                element.type
                                            )}

                                            <span className="truncate text-sm font-medium text-slate-700">
                                                {getElementLabel(
                                                    element
                                                )}
                                            </span>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() =>
                                                toggleElementLock(element)
                                            }
                                            aria-label={`${element.properties?.locked === true ? "Unlock" : "Lock"} ${getElementLabel(element)}`}
                                            title={`${element.properties?.locked === true ? "Unlock" : "Lock"} element`}
                                            className={`rounded p-1 ${
                                                element.properties?.locked === true
                                                    ? "text-amber-600 hover:bg-amber-50"
                                                    : "text-slate-500 hover:bg-slate-100"
                                            }`}
                                        >
                                            {element.properties?.locked === true ? (
                                                <Lock size={15} />
                                            ) : (
                                                <Unlock size={15} />
                                            )}
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() =>
                                                handleDeleteElement(
                                                    element.id
                                                )
                                            }
                                            className="rounded p-1 text-red-500 hover:bg-red-50"
                                        >
                                            <Trash2 size={15} />
                                        </button>
                                    </div>
                                ))}
                        </div>
                    </section>
                </aside>

                <section className="rounded-xl bg-slate-200 p-4 shadow-sm sm:p-6">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-lg font-semibold text-[#07345d]">
                            Design Preview
                        </h2>

                        <span className="rounded-full bg-white px-3 py-1 text-xs text-slate-600">
                            {widthMm}mm × {heightMm}mm
                        </span>
                    </div>

                    <div className="flex min-h-[500px] items-center justify-center overflow-auto rounded-lg bg-slate-300 p-4">
                        <div
                            ref={canvasRef}
                            onPointerDown={(event) => {
                                if (event.target === event.currentTarget) {
                                    setSelectedElementId(null);
                                    setSuccess("");
                                }
                            }}
                            className="relative overflow-hidden border-2 border-slate-400 bg-white shadow-xl"
                            style={{
                                width: "min(100%, 650px)",
                                aspectRatio: `${widthMm} / ${heightMm}`,
                                backgroundImage:
                                    activeSide === "front"
                                        ? frontPreview
                                            ? `url("${frontPreview}")`
                                            : "none"
                                        : backPreview
                                        ? `url("${backPreview}")`
                                        : "none",
                                backgroundSize: "100% 100%",
                                backgroundPosition: "center",
                                backgroundRepeat: "no-repeat",
                                touchAction: "none",
                            }}
                        >
                            {visibleElements.map((element) => (
                                <div
                                    key={element.id}
                                    onPointerDown={(event) =>
                                        handleElementPointerDown(
                                            event,
                                            element
                                        )
                                    }
                                    className={`absolute select-none overflow-visible ${
                                        ["static_text", "student_name", "student_id", "nic", "manufacture_date", "eclass_logo"].includes(element.type)
                                            ? ""
                                            : "border border-dashed px-1"
                                    } ${
                                        String(selectedElementId) === String(element.id)
                                            ? "ring-2 ring-[#1688bd] ring-offset-1"
                                            : ""
                                    }`}
                                    style={{
                                        left: `${
                                            (element.x_mm / widthMm) *
                                            100
                                        }%`,
                                        top: `${
                                            (element.y_mm / heightMm) *
                                            100
                                        }%`,
                                        width: `${
                                            (element.width_mm / widthMm) *
                                            100
                                        }%`,
                                        height: `${
                                            (element.height_mm /
                                                heightMm) *
                                            100
                                        }%`,
                                        zIndex: element.z_index,
                                        boxSizing: "border-box",
                                        ...(element.type === "student_id"
                                            ? {
                                                  border: `${Number(element.properties?.border_width_mm ?? element.properties?.border_width ?? 0.2)}mm solid #64748b`,
                                                  borderRadius: `${Number(element.properties?.border_radius_mm ?? 1)}mm`,
                                              }
                                            : {}),

                                        // Keep the manufacture-date preview aligned inside
                                        // the exact same saved mm box used by the PDF renderer.
                                        // Other element types keep their existing layout behavior.
                                        display:
                                            element.type === "manufacture_date"
                                                ? "flex"
                                                : undefined,
                                        alignItems:
                                            element.type === "manufacture_date"
                                                ? "center"
                                                : undefined,
                                        justifyContent:
                                            element.type === "manufacture_date"
                                                ? "flex-start"
                                                : undefined,
                                        lineHeight:
                                            element.type === "manufacture_date"
                                                ? 1
                                                : 1,
                                        textAlign:
                                            element.properties?.text_alignment || "left",
                                        fontWeight:
                                            element.properties?.font_weight || "normal",

                                        fontSize: `${element.properties?.font_size || 12}px`,
                                        color: element.properties?.text_color || "#111827",
                                        backgroundColor:
                                            element.type === "eclass_logo" ||
                                            element.type === "manufacture_date" ||
                                            element.properties?.show_background === false
                                                ? "transparent"
                                                : element.type === "student_id"
                                                ? "#ffffff"
                                                : hexToRgba(
                                                      element.properties?.background_color || "#ffffff",
                                                      element.properties?.opacity ?? 1
                                                  ),
                                    }}
                                >
                                    {element.type === "eclass_logo" ? (
                                        <img
                                            src="/eclass_logo.png"
                                            alt="E-Class Logo"
                                            draggable="false"
                                            className="h-full w-full object-contain"
                                        />
                                    ) : element.type === "photo" ? (
                                        <div className="flex h-full items-center justify-center text-xs text-slate-500">
                                            Student Photo
                                        </div>
                                    ) : element.type === "barcode" ? (
                                        <div className="flex h-full w-full items-center justify-center gap-1 font-mono text-slate-700">
                                            <span className="-rotate-90 whitespace-nowrap text-[0.45em]">
                                                0001
                                            </span>
                                            <div className="flex min-w-0 flex-col items-center justify-center leading-none">
                                                <span className="text-[0.65em]">
                                                    ||| || |||| |||
                                                </span>
                                                <span className="mt-0.5 whitespace-nowrap text-[0.4em] tracking-[0.08em]">
                                                    00000001
                                                </span>
                                            </div>
                                        </div>
                                    ) : element.type === "student_id" ? (
                                        <div className="grid h-full w-full grid-cols-8 gap-0">
                                            {Array.from(STUDENT_ID_PREVIEW_VALUE).map((character, index) => (
                                                <div
                                                    key={index}
                                                    className="flex items-center justify-center text-[0.65em]"
                                                    style={{
                                                        borderLeft:
                                                            index === 0
                                                                ? "none"
                                                                : `${Number(element.properties?.border_width_mm ?? element.properties?.border_width ?? 0.2)}mm solid #64748b`,
                                                        backgroundColor: "#ffffff",
                                                        color: element.properties?.text_color || "#111827",
                                                    }}
                                                >
                                                    {character}
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <span>
                                            {element.type === "manufacture_date"
                                                ? getManufactureDatePreviewText()
                                                : element.type === "student_name"
                                                ? "First Name Last Name"
                                                : element.type === "nic"
                                                ? "NIC"
                                                : element.type === "static_text"
                                                ? (element.text ||
                                                      element.properties?.text ||
                                                      getElementLabel(element))
                                                : getElementLabel(element)}
                                        </span>
                                    )}

                                    {String(
                                        selectedElementId
                                    ) === String(element.id) &&
                                        element.properties?.locked !== true && (
                                        <div
                                            onPointerDown={(event) =>
                                                handleResizePointerDown(
                                                    event,
                                                    element
                                                )
                                            }
                                            className="absolute -bottom-1 -right-1 h-3 w-3 cursor-se-resize rounded-sm bg-[#1688bd]"
                                        />
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>

                    {selectedElement && (
                        <div className="mt-4 rounded-lg bg-white p-4">
                            <div className="flex items-center gap-2 text-sm text-slate-600">
                                <Move size={15} />
                                {selectedElement.properties?.locked === true
                                    ? "This element is locked."
                                    : "Drag the selected element to reposition it."}
                            </div>

                            <p className="mt-1 text-xs text-slate-500">
                                {selectedElement.properties?.locked === true
                                    ? "Unlock it to move or resize."
                                    : "Drag the blue corner to resize it."}
                            </p>
                        </div>
                    )}
                </section>

                <aside className="rounded-xl bg-white p-4 shadow-sm">
                    {error && (
                        <div className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">
                            {error}
                        </div>
                    )}

                    {success && (
                        <div className="mb-4 rounded-lg bg-green-50 p-3 text-sm text-green-700">
                            {success}
                        </div>
                    )}

                    <h2 className="mb-4 text-lg font-semibold text-[#07345d]">
                        {selectedElement
                            ? "Edit Element"
                            : "Add Element"}
                    </h2>

                    <form
                        onSubmit={handleAddElement}
                        className="space-y-4"
                    >
                        <div>
                            <label className="mb-1 block text-sm font-medium text-slate-700">
                                Element Type
                            </label>

                            <select
                                name="type"
                                value={elementForm.type}
                                onChange={handleTypeChange}
                                disabled={
                                    selectedElement?.type === "eclass_logo" ||
                                    selectedElement?.properties?.locked === true
                                }
                                className="w-full rounded-lg border border-slate-300 px-3 py-2"
                            >
                                {activeSide === "back" ? (
                                    <>
                                        <option value="static_text">
                                            Static Text
                                        </option>
                                        <option value="manufacture_date">
                                            Manufacture Date
                                        </option>
                                        {(!selectedElement ||
                                            selectedElement.type === "eclass_logo") && (
                                            <option value="eclass_logo">
                                                E-Class Logo
                                            </option>
                                        )}
                                    </>
                                ) : (
                                    <>
                                        <option value="static_text">
                                            Static Text
                                        </option>
                                        <option value="student_name">
                                            Student Name
                                        </option>
                                        <option value="student_id">
                                            Student ID
                                        </option>
                                        <option value="nic">
                                            NIC
                                        </option>
                                        <option value="manufacture_date">
                                            Manufacture Date
                                        </option>
                                        <option value="photo">
                                            Student Photo
                                        </option>
                                        <option value="barcode">
                                            Barcode
                                        </option>
                                    </>
                                )}
                            </select>
                        </div>

                        {elementForm.type !== "eclass_logo" && (
                        <>
                        <div>
                            <label className="mb-1 block text-sm font-medium text-slate-700">
                                Text
                            </label>

                            <input
                                name="text"
                                value={elementForm.text}
                                onChange={handleFormChange}
                                placeholder="Display text"
                                disabled={
                                    elementForm.type === "student_name" ||
                                    elementForm.type === "nic"
                                }
                                className={`w-full rounded-lg border border-slate-300 px-3 py-2 ${
                                    elementForm.type === "student_name" || elementForm.type === "nic"
                                        ? "cursor-not-allowed bg-slate-100 text-slate-500"
                                        : ""
                                }`}
                            />
                        </div>

                        {elementForm.type === "student_name" && (
                            <div>
                                <label className="mb-1 block text-sm font-medium text-slate-700">
                                    Student Name Source
                                </label>

                                <div className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700">
                                    First Name + Last Name
                                </div>
                            </div>
                        )}

                        {elementForm.type === "nic" && (
                            <div>
                                <label className="mb-1 block text-sm font-medium text-slate-700">
                                    NIC Source
                                </label>

                                <div className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700">
                                    Student data → NIC
                                </div>
                            </div>
                        )}
                        </>
                        )}

                        <div className="grid grid-cols-2 gap-3">
                            {[
                                ["x_mm", "X Position (mm)"],
                                ["y_mm", "Y Position (mm)"],
                                ["width_mm", "Width (mm)"],
                                ["height_mm", "Height (mm)"],
                            ].map(([name, label]) => (
                                <div key={name}>
                                    <label className="mb-1 block text-sm font-medium text-slate-700">
                                        {label}
                                    </label>

                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        name={name}
                                        value={elementForm[name]}
                                        onChange={handleFormChange}
                                        disabled={
                                            selectedElement?.properties?.locked === true
                                        }
                                        className={`w-full rounded-lg border border-slate-300 px-3 py-2 ${
                                            selectedElement?.properties?.locked === true
                                                ? "cursor-not-allowed bg-slate-100"
                                                : ""
                                        }`}
                                    />
                                </div>
                            ))}
                        </div>

                        {elementForm.type !== "eclass_logo" && (
                        <>
                        <div>
                            <label className="mb-1 block text-sm font-medium text-slate-700">
                                Font Size
                            </label>

                            <input
                                type="number"
                                min="6"
                                max="100"
                                name="font_size"
                                value={elementForm.font_size}
                                onChange={handleFormChange}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2"
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="mb-1 block text-sm font-medium text-slate-700">
                                    Text Alignment
                                </label>
                                <select
                                    name="text_alignment"
                                    value={elementForm.text_alignment || "left"}
                                    onChange={handleFormChange}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                                >
                                    <option value="left">Left</option>
                                    <option value="center">Center</option>
                                    <option value="right">Right</option>
                                </select>
                            </div>
                            <div>
                                <label className="mb-1 block text-sm font-medium text-slate-700">
                                    Font Weight
                                </label>
                                <select
                                    name="font_weight"
                                    value={elementForm.font_weight || "normal"}
                                    onChange={handleFormChange}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                                >
                                    <option value="normal">Normal</option>
                                    <option value="bold">Bold</option>
                                </select>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="mb-1 block text-sm font-medium text-slate-700">Text Color</label>
                                <input type="color" name="text_color" value={elementForm.text_color} onChange={handleFormChange} className="h-10 w-full rounded-lg border border-slate-300" />
                            </div>
                            <div>
                                <label className="mb-1 block text-sm font-medium text-slate-700">Box Color</label>
                                <input type="color" name="background_color" value={elementForm.background_color} onChange={handleFormChange} className="h-10 w-full rounded-lg border border-slate-300" />
                            </div>
                        </div>

                        <div>
                            <label className="mb-1 block text-sm font-medium text-slate-700">Box Opacity: {Math.round(Number(elementForm.opacity) * 100)}%</label>
                            <input type="range" min="0" max="1" step="0.05" name="opacity" value={elementForm.opacity} onChange={handleFormChange} className="w-full" />
                        </div>

                        <label className="flex items-center gap-2 text-sm text-slate-700">
                            <input type="checkbox" name="show_background" checked={elementForm.show_background} onChange={(event) => handleFormChange({ target: { name: "show_background", value: event.target.checked } })} />
                            Show background box
                        </label>
                        </>
                        )}

                        {!(selectedElement?.type === "eclass_logo") && (
                            <button
                                type="submit"
                                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#1688bd] px-4 py-2 text-white hover:bg-[#11739f]"
                            >
                                {selectedElement ? <Save size={18} /> : <Plus size={18} />}
                                {selectedElement
                                    ? "Update Element"
                                    : "Add Element"}
                            </button>
                        )}

                        {selectedElement && (
                            <button
                                type="button"
                                onClick={() =>
                                    handleDeleteElement(
                                        selectedElement.id
                                    )
                                }
                                className="flex w-full items-center justify-center gap-2 rounded-lg bg-red-50 px-4 py-2 text-red-600 hover:bg-red-100"
                            >
                                <Trash2 size={18} />
                                Remove Selected Element
                            </button>
                        )}
                    </form>
                </aside>
            </main>
        </div>
    );
}

