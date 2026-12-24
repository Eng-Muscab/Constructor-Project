import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { usePermission } from "../hooks/usePermission";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import AddImagesModal from "./AddImagesModal";
import AppLoader from "./AppLoader";
import DeleteDialog from "./DeleteDialog";
import Icon from "./Icon";
import "./project-breakdown.css";

type RecordImage = { id: number | string; title: string; image_url: string; created_at: string | null; who: string | null; can_delete: boolean; is_primary: boolean };

/** Photo gallery on a record's details page. The primary image is the main picture of the record. */
export default function RecordImages({ resource, recordId, onPrimary }: { resource: string; recordId: string; onPrimary?: (url: string | null) => void }) {
    const endpoint = `/construction/${resource}/${recordId}/images`;
    const canEdit = usePermission().hasPermission(`edit ${resource}`);
    const [images, setImages] = useState<RecordImage[] | null>(null);
    const [error, setError] = useState("");
    const [adding, setAdding] = useState(false);
    const [changing, setChanging] = useState(false);
    const primaryChanged = useRef(onPrimary);
    primaryChanged.current = onPrimary;
    const [deleting, setDeleting] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<RecordImage | null>(null);

    const load = useCallback(async () => {
        try {
            const rows: RecordImage[] = (await axiosInstance.get(endpoint)).data.data;
            setImages(rows);
            primaryChanged.current?.(rows.find(image => image.is_primary)?.image_url ?? null);
            setError("");
        } catch (requestError) {
            setError(apiError(requestError));
        }
    }, [endpoint]);
    useEffect(() => { void load(); }, [load]);

    const choosePrimary = async (image: RecordImage) => {
        setChanging(true);
        try {
            await axiosInstance.patch(`${endpoint}/${image.id}/primary`);
            toast.success("Primary image changed.");
            await load();
        } catch (requestError) {
            toast.error(apiError(requestError));
        } finally {
            setChanging(false);
        }
    };

    const remove = async (reason: string) => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await axiosInstance.delete(`${endpoint}/${deleteTarget.id}`, { data: { reason } });
            toast.success("Image deleted.");
            setDeleteTarget(null);
            await load();
        } catch (requestError) {
            toast.error(apiError(requestError));
        } finally {
            setDeleting(false);
        }
    };

    if (error) return <div role="alert" className="alert alert-danger">{error}</div>;
    if (!images) return <AppLoader size="table"/>;

    return <div className="project-breakdown">
        <div className="project-breakdown__bar">
            <p>{images.length} {images.length === 1 ? "image" : "images"}</p>
            {canEdit && <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={15}/> Add images</button>}
        </div>
        {images.length
            ? <div className="construction-record-detail__image-grid project-images">
                {images.map(image => <figure key={image.id} className={image.is_primary ? "is-primary" : ""}>
                    <a href={image.image_url} target="_blank" rel="noreferrer" title="Open full size"><img src={image.image_url} alt={image.title} loading="lazy"/></a>
                    <figcaption>
                        <span><b title={image.title}>{image.title}</b>{image.created_at && <small>{image.who || "System"} · {new Date(image.created_at).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" })}</small>}</span>
                        {canEdit && image.can_delete && <span className="row-actions"><button type="button" className="danger" title="Delete image" aria-label={`Delete ${image.title}`} onClick={() => setDeleteTarget(image)}><Icon name="delete" size={15}/></button></span>}
                    </figcaption>
                    {image.can_delete && (canEdit
                        ? <label className="image-primary"><input type="checkbox" checked={image.is_primary} disabled={changing || image.is_primary} onChange={() => void choosePrimary(image)}/><span>Primary image</span></label>
                        : image.is_primary && <span className="image-primary">Primary image</span>)}
                </figure>)}
            </div>
            : <p className="construction-record-detail__empty">No images have been added yet.</p>}
        {adding && <AddImagesModal endpoint={endpoint} hasPrimary={images.some(image => image.is_primary)} onClose={() => setAdding(false)} onSaved={load}/>}
        <DeleteDialog
            open={!!deleteTarget}
            title="Delete Image"
            message={`Are you sure you want to delete ${deleteTarget?.title ?? "this image"}? The file cannot be restored.`}
            pending={deleting}
            onClose={() => setDeleteTarget(null)}
            onDelete={reason => void remove(reason)}
        />
    </div>;
}
