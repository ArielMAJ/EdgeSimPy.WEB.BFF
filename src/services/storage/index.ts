import config from "../../config";
import LocalStorage from "./local.storage";
import { FileStorage } from "./types";
import VercelBlobStorage from "./vercel-blob.storage";

export const localStorage =
  config.STORAGE_PROVIDER === "local"
    ? new LocalStorage({
        directory: config.LOCAL_STORAGE_DIRECTORY,
        secret: config.LOCAL_STORAGE_SECRET,
        appUrl: config.PUBLIC_URL,
        servicesUrl: config.INTERNAL_URL,
      })
    : null;

const storage: FileStorage = localStorage ?? new VercelBlobStorage();

export default storage;
export * from "./types";
