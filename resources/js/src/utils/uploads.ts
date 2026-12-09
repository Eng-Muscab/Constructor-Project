import axiosInstance from "./axios";

export const uploadUserPhoto = async (file: File): Promise<string> => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 2 * 1024 * 1024) {
        throw new Error("Choose a JPEG, PNG or WebP image up to 2 MB.");
    }
    const body = new FormData();
    body.append("photo", file);
    const response = await axiosInstance.post("/users/upload-photo", body, {
        headers: { "Content-Type": "multipart/form-data" },
    });
    const url = response.data?.data?.url;
    if (typeof url !== "string" || !url) throw new Error("The uploaded image URL was not returned.");
    return url;
};
