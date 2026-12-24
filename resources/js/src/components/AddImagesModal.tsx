import { ChangeEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import Icon from "./Icon";
import Modal from "./Modal";

type Picked = { key: number; file: File; preview: string };

const MAX_SIZE = 10 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/** Collects several images with the + box, lets one be ticked as primary, and saves them together. */
export default function AddImagesModal({ endpoint, hasPrimary, onClose, onSaved }: { endpoint: string; hasPrimary: boolean; onClose: () => void; onSaved: () => Promise<void> }) {
    const input = useRef<HTMLInputElement>(null);
    const nextKey = useRef(1);
    const [picked, setPicked] = useState<Picked[]>([]);
    const [primary, setPrimary] = useState<number | null>(null);
    const [progress, setProgress] = useState("");

    const previews = useRef<Picked[]>([]);
    previews.current = picked;
    useEffect(() => () => previews.current.forEach(image => URL.revokeObjectURL(image.preview)), []);

    // A record always has a primary image, so without one the first picked image is it.
    const primaryKey = picked.some(image => image.key === primary) ? primary : hasPrimary ? null : picked[0]?.key ?? null;

    const pick = (event: ChangeEvent<HTMLInputElement>) => {
        const files = [...(event.target.files ?? [])];
        event.target.value = "";
        const good = files.filter(file => {
            const allowed = TYPES.includes(file.type) && file.size <= MAX_SIZE;
            if (!allowed) toast.error(`${file.name}: use a JPG, PNG, WEBP or GIF of 10 MB or less.`);
            return allowed;
        });
        const added = good.map(file => ({ key: nextKey.current++, file, preview: URL.createObjectURL(file) }));
        setPicked(current => [...current, ...added]);
    };
    const drop = (image: Picked) => {
        URL.revokeObjectURL(image.preview);
        setPicked(current => current.filter(other => other.key !== image.key));
    };

    const save = async () => {
        // The primary image goes first, so it is never replaced by another one on the way.
        const queue = [...picked].sort((a, b) => Number(b.key === primaryKey) - Number(a.key === primaryKey));
        let saved = 0;
        for (const [index, image] of queue.entries()) {
            setProgress(`Saving ${index + 1} of ${queue.length}…`);
            const body = new FormData();
            body.append("image", image.file);
            if (image.key === primaryKey) body.append("is_primary", "1");
            try {
                await axiosInstance.post(endpoint, body, { headers: { "Content-Type": "multipart/form-data" } });
                saved++;
                drop(image);
            } catch (requestError) {
                toast.error(`${image.file.name}: ${apiError(requestError)}`);
            }
        }
        if (saved) {
            toast.success(saved === 1 ? "Image added." : `${saved} images added.`);
            await onSaved();
        }
        setProgress("");
        // Images that could not be saved stay here to try again.
        if (saved === queue.length) onClose();
    };
    const close = () => { if (!progress) onClose(); };

    return <Modal
        open
        size="wide"
        title="Add Images"
        subtitle="Press + to add as many images as you need, then save them together."
        onClose={close}
        footer={<>
            <button type="button" className="btn btn-cancel" disabled={!!progress} onClick={close}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={!picked.length || !!progress} onClick={() => void save()}>{progress || (picked.length > 1 ? `Save ${picked.length} Images` : "Save Image")}</button>
        </>}
    >
        <div className="add-images">
            {picked.map(image => <figure key={image.key} className={image.key === primaryKey ? "is-primary" : ""}>
                <img src={image.preview} alt={image.file.name}/>
                <button type="button" className="add-images__remove" disabled={!!progress} title="Remove" aria-label={`Remove ${image.file.name}`} onClick={() => drop(image)}><Icon name="close" size={13}/></button>
                <label className="image-primary"><input type="checkbox" disabled={!!progress} checked={image.key === primaryKey} onChange={event => setPrimary(event.target.checked ? image.key : null)}/><span>Primary image</span></label>
            </figure>)}
            <button type="button" className="add-images__plus" disabled={!!progress} onClick={() => input.current?.click()}><Icon name="plus" size={26}/><span>{picked.length ? "Add more" : "Add images"}</span></button>
        </div>
        <p className="add-images__hint">JPG, PNG, WEBP or GIF, up to 10 MB each. The primary image is the main picture of this record.</p>
        <input ref={input} type="file" accept={TYPES.join(",")} multiple hidden aria-label="Images to add" onChange={pick}/>
    </Modal>;
}
