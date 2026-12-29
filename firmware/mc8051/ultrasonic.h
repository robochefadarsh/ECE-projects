#ifndef CHIMERA_X_ULTRASONIC_H
#define CHIMERA_X_ULTRASONIC_H

/*
 * HC-SR04 Ultrasonic Sensor Driver Interface (Placeholder)
 * Datasheet requirements:
 *   - Supply: +5V DC
 *   - TRIG pulse: >= 10 us HIGH
 *   - Measurement cycle gap: >= 60 ms to avoid residual echo interference
 *   - Range: 2 cm to 400 cm
 *   - Formula (12T @ 11.0592 MHz): 1 machine cycle = 1.085 us
 *     Distance (cm) = Echo_Time_us / 58
 *
 * TODO [VERIFY]: Assign actual TRIG and ECHO port pins after inspecting
 * the 8051 I2C PRO-2 trainer board connector header.
 */

void ultrasonic_init_placeholder(void);
unsigned char ultrasonic_read_cm_placeholder(unsigned int *out_distance_cm);

#endif
