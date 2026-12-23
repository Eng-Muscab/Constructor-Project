import { ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { usePermission } from "../hooks/usePermission";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import DeleteDialog from "./DeleteDialog";
import Icon from "./Icon";
import "./project-breakdown.css";

type RecordImage = { id: number | string; title: string; image_url: string; created_at: string | null; who: string | null; can_delete: boolean };

const MAX_SIZE = 10 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/** Photo gallery on a record's details page; several photos can be added at once. */
export default function RecordImages({ resource, recordId }: { resource: string; recordId: string }) {
    const endpoint = `/construction/${resource}/${recordId}/images`;
    const canEdit = usePermission().hasPermission(`edit ${resource}`);
    const input = useRef<HTMLInputElement>(null);
    const [images, setImages] = useState<RecordImage[] | null>(null);
    const [error, setError] = useState("");
    const [progress, setProgress] = useState("");
    const [deleting, setDeleting] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<RecordImage | null>(null);

    const load = useCallback(async () => {
        try {
            setImages((await axiosInstance.get(endpoint)).data.data);
            setError("");
        } catch (requestError) {
            setError(apiError(requestError));
        }
    }, [endpoint]);
    useEffect(() => { void load(); }, [load]);

    const upload = async (event: ChangeEvent<HTMLInputElement>) => {
        const files = [...(event.target.files ?? [])];
        event.target.value = "";
        let added = 0;
        for (const [index, file] of files.entries()) {
            if (!TYPES.includes(file.type) || file.size > MAX_SIZE) {
                toast.error(`${file.name}: use a JPG, PNG, WEBP or GIF of 10 MB or less.`);
                continue;
            }
            setProgress(`Uploading ${index + 1} of ${files.length}…`);
            const body = new FormData();
            body.append("image", file);
            try {
                await axiosInstance.post(endpoint, body, { headers: { "Content-Type": "multipart/form-data" } });
                added++;
            } catch (requestError) {
                toast.error(`${file.name}: ${apiError(requestError)}`);
            }
        }
        setProgress("");
        if (added) {
            toast.success(added === 1 ? "Image added." : `${added} images added.`);
            await load();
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
    if (!images) return <div className="construction-record-detail__state">Loading images…</div>;

    return <div className="project-breakdown">
        <div className="project-breakdown__bar">
            <p aria-live="polite">{progress || `${images.length} ${images.length === 1 ? "image" : "images"}`}</p>
            {canEdit && <button type="button" className="btn btn-primary" disabled={!!progress} onClick={() => input.current?.click()}><Icon name="plus" size={15}/> Add images</button>}
            <input ref={input} type="file" accept={TYPES.join(",")} multiple hidden aria-label="Images to add" onChange={event => void upload(event)}/>
        </div>
        {images.length
            ? <div className="construction-record-detail__image-grid project-images">
                {images.map(image => <figure key={image.id}>
                    <a href={image.image_url} target="_blank" rel="noreferrer" title="Open full size"><img src={image.image_url} alt={image.title} loading="lazy"/></a>
                    <figcaption>
                        <span><b title={image.title}>{image.title}</b>{image.created_at && <small>{image.who || "System"} · {new Date(image.created_at).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" })}</small>}</span>
                        {canEdit && image.can_delete && <span className="row-actions"><button type="button" className="danger" title="Delete image" aria-label={`Delete ${image.title}`} onClick={() => setDeleteTarget(image)}><Icon name="delete" size={15}/></button></span>}
                    </figcaption>
                </figure>)}
            </div>
            : <p className="construction-record-detail__empty">No images have been added yet.</p>}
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
