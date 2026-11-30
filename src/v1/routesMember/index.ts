import { Router } from "express";
import type{Express,Request,Response} from "express";
import { deleteWorkout, getAllMembers, getMember, getMemberBuddy, getWorkoutRecomendation, patchWorkout, postWorkout } from "../../controller/controller";
import apicache from "apicache";

const cache = apicache.middleware;
const router:Router = Router();
router.get("/",cache("1 minutes"),getAllMembers);
router.get("/:id",getMember);
router.get("/:id/buddys",getMemberBuddy);
router.get("/:id/recomendatedworkouts",getWorkoutRecomendation);
//cambiar
router.post("/",postWorkout);
router.patch("/:id",patchWorkout);
router.delete("/:id",deleteWorkout)

export default router;
