import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import http from 'http';
import userRouter from "./routes/users.routes.js";
import { errorHandler } from './middlewares/errorHandler.js';
import authRouter from "./routes/autn.routes.js";
import clientRequestRouter from "./routes/client_request.routes.js";
import driverPositionRouter from "./routes/driver_position.routes.js";
import driverTripOfferRouter from "./routes/driver_trip_offer.routes.js";
import driverCarInfoRautes from "./routes/driver_car_info.routes.js";
import chatMessageRouter from "./routes/chat_message.routes.js";
import countryConfigRouter from "./routes/countryConfigRoutes.js"; 
import driverWalletRouter from "./routes/driver_wallet.routes.js";
import userCardRouter from "./routes/user_card.routes.js";
import withdrawalRoutes from './routes/WithdrawalRoutes.js';
import paymentRoutes from './routes/PaymentRoutes.js';
import cancellationRouter from './routes/cancellation.routes.js';
import veterinaryRouter from './routes/veterinary.routes.js';
import passwordRecoveryRoutes from './routes/password_recovery.routes.js';
import { initializaSocket } from './sockets/socketHandler.js';

dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const publicDir = path.join(__dirname, "../public");
const baseUploadsDir = path.join(publicDir, "uploads");
const usersUploadsDir = path.join(baseUploadsDir, "users");
if (!fs.existsSync(baseUploadsDir)) {
  fs.mkdirSync(baseUploadsDir, { recursive: true });
}
if (!fs.existsSync(usersUploadsDir)) {
  fs.mkdirSync(usersUploadsDir, { recursive: true });
}
app.use(cors());
app.use(express.json());
app.use("/uploads", express.static(baseUploadsDir));
app.use(express.static(publicDir));
app.use("/users", userRouter);
app.use("/auth", authRouter);
app.use("/drivers-position", driverPositionRouter);
app.use("/client-requests", clientRequestRouter);
app.use("/driver-trip-offers", driverTripOfferRouter);
app.use("/driver-car-info", driverCarInfoRautes);
app.use("/chat", chatMessageRouter); 
app.use("/country-config", countryConfigRouter); 
app.use("/driver_wallet", driverWalletRouter);
app.use("/user-cards", userCardRouter);
app.use('/api/payments', paymentRoutes);
app.use('/withdrawal', withdrawalRoutes);
app.use('/cancellation', cancellationRouter);
app.use('/veterinaries', veterinaryRouter); 
app.use('/api/auth', passwordRecoveryRoutes);
app.get("/", (req, res) => {
  res.json({ message: "BIENVENIDOS A TODOS" });
});
app.use(errorHandler);
const server = http.createServer(app);
initializaSocket(server);
const PORT = process.env.PORT || 3000;
server.listen(Number(PORT), "0.0.0.0", () => {
  console.log(`Servidor corriendo en el puerto ${PORT}`);
});

